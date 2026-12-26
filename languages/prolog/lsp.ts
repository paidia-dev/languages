/**
 * The language worker of the Prolog package: diagnostics, hover, completion
 * and definitions from a SWI-Prolog that has loaded the document (swipl.ts), in a worker of
 * its own so that a program that never ends restarts the runner and not the
 * editor.
 *
 * The document is consulted with only its declarations executed (`dynamic`,
 * `op`, `use_module`, …; runner.pl's `check` mode), so nothing the program does
 * runs while typing: a directive that does something is dropped, so are the
 * program's hooks (`term_expansion` and the like), and a `:- if(Goal)` calls
 * only a safe Goal, within a bounded number of inferences. Diagnostics are what SWI-Prolog reports while loading
 * (syntax errors, singleton variables, clauses that are not together) and the
 * calls to predicates that nothing defines. Hover, completion and definitions ask the same
 * instance about the program's own predicates, the built-ins and the library.
 * The last document's instance is kept, and the next change replaces it.
 */
import {
  type CompletionItem,
  type Diagnostic,
  type TextDocument,
  type Position,
  serve,
} from "@paidia/worker";
import { placeOf } from "../own-names.ts";
import { arity, isCode, wordAt } from "./lexical.ts";
import { fromNote, type Note } from "./notes.ts";
import { fromOffset, splitLines } from "./positions.ts";
import RUNNER from "./runner.pl?raw";
import { siteLibraries } from "./site.ts";
import { boot, fresh, type Instance } from "./swipl.ts";

const MAIN = "/work/main.pl";

interface Undefined {
  calls: { name: string; arity: number; module: string; from: number; to: number }[];
}

interface Analysis {
  text: string;
  prolog: Instance;
  diagnostics: Diagnostic[];
}

let analysed: Promise<Analysis> | undefined;
let analysedText: string | undefined;

function analyse(document: TextDocument): Promise<Analysis> {
  if (analysed && analysedText === document.text) return analysed;
  const text = document.text;
  analysedText = text;
  analysed = (async () => {
    const prolog = await fresh({ [MAIN]: text }, { write: () => {} });
    const loaded = prolog.call("load", "check", [MAIN]) as { notes: Note[] };
    const lines = splitLines(text);
    const diagnostics = loaded.notes.flatMap((note) => fromNote(lines, note));
    const undefinedCalls = prolog.call("undefined") as Undefined;
    for (const call of undefinedCalls.calls) {
      const qualified = call.module ? `${call.module}:${call.name}` : call.name;
      diagnostics.push({
        range: {
          start: fromOffset(lines, call.from),
          end: fromOffset(lines, call.to),
        },
        severity: 2,
        message: `Unknown procedure: ${qualified}/${call.arity}`,
        source: "swipl",
        code: "undefined",
      });
    }
    return { text, prolog, diagnostics };
  })();
  return analysed;
}

interface Described {
  name: string;
  arity: number;
  kind: "program" | "built-in" | "library";
  iso?: boolean;
  library?: string;
  dynamic?: boolean;
  clauses?: string[];
  total?: number;
  /** Of its first clause, from 0; -1 for one that has none in the program. */
  line?: number;
}

function describe(item: Described): string {
  const title = `**${item.name}/${item.arity}**`;
  if (item.kind === "built-in") return `${title}: built-in predicate${item.iso ? " (ISO)" : ""}`;
  if (item.kind === "library") return `${title}: \`library(${item.library})\``;
  const clauses = item.clauses ?? [];
  const count = item.total ?? clauses.length;
  const head = `${title}: ${item.dynamic ? "dynamic, " : ""}${count} ${count === 1 ? "clause" : "clauses"} in this program`;
  if (clauses.length === 0) return head;
  const more = count > clauses.length ? `\n% … ${count - clauses.length} more` : "";
  return `${head}\n\n\`\`\`prolog\n${clauses.join("\n")}${more}\n\`\`\``;
}

/** What SWI-Prolog knows of the predicate at a place. */
async function described(document: TextDocument, at: Position): Promise<Described[]> {
  const lines = splitLines(document.text);
  const line = lines[at.line] ?? "";
  const word = wordAt(line, at.character);
  if (!word) return [];
  const name = line.slice(word.start, word.end);
  // Variables and numbers are not predicates.
  if (!/^[\p{Ll}]|^[#$&*+\-./:<=>?@^~\\]/u.test(name)) return [];
  const text = document.text.replace(/\r\n?/g, "\n");
  const offset = lines.slice(0, at.line).reduce((n, l) => n + l.length + 1, 0);
  if (!isCode(text, offset + word.start, offset + word.end)) return [];
  // A call's arity is its arguments'; a name alone matches every arity.
  let arities = -1;
  if (line[word.end] === "(") arities = arity(text, offset + word.end) ?? -1;
  const { prolog } = await analyse(document);
  const answer = prolog.call("hover", name, arities) as { items: Described[] } | undefined;
  return answer?.items ?? [];
}

serve({
  name: "swipl",
  diagnose: async (document) => (await analyse(document)).diagnostics,

  hover: async (document, at) => (await described(document, at)).map(describe).join("\n\n") || null,

  requests: {
    "textDocument/definition": async ({ position }, _, document) =>
      (await described(document, position)).flatMap(({ name, line = -1 }) =>
        line < 0 ? [] : [placeOf(document, line, name)],
      ),
  },

  completion: async (document, at: Position) => {
    const line = splitLines(document.text)[at.line] ?? "";
    const before = line.slice(0, at.character);
    // The site's own libraries, whose names no predicate gives.
    const typed = /\blibrary\(([\w/]*)$/.exec(before)?.[1];
    if (typed !== undefined) {
      const { files } = await site;
      const range = { start: { ...at, character: at.character - typed.length }, end: at };
      return [...files.keys()].map((path) => {
        const name = path.replace(/\.qlf$/, "");
        return { label: name, kind: 9, textEdit: { range, newText: name } };
      });
    }
    const prefix = /[\p{Ll}][\p{L}\p{N}_]*$/u.exec(before)?.[0];
    if (prefix === undefined) return [];
    const { prolog } = await analyse(document);
    const answer = prolog.call("complete", prefix) as
      | { items: { name: string; arities: number[]; kind: string }[] }
      | undefined;
    const edit = {
      start: { line: at.line, character: at.character - prefix.length },
      end: { line: at.line, character: at.character },
    };
    return (answer?.items ?? []).map(
      (item, rank): CompletionItem => ({
        label: item.name,
        kind: 3,
        detail: `${item.arities.map((a) => `/${a}`).join(", ")}  ${item.kind}`,
        sortText: String(rank).padStart(4, "0"),
        textEdit: { range: edit, newText: item.name },
      }),
    );
  },
});

const site = siteLibraries();
self.playground.starting(boot(RUNNER, site));
