/**
 * The language worker of the Prolog package: diagnostics, hover and completion
 * from a SWI-Prolog that has loaded the document (swipl.ts), in a worker of
 * its own so that a program that never ends restarts the runner and not the
 * editor.
 *
 * The document is consulted with only its declarations executed (`dynamic`,
 * `op`, `use_module`, …; runner.pl's `check` mode), so nothing the program does
 * runs while typing: a directive that does something is dropped, so are the
 * program's hooks (`term_expansion` and the like), and a `:- if(Goal)` calls
 * only a safe Goal, within a bounded number of inferences. Diagnostics are what SWI-Prolog reports while loading
 * (syntax errors, singleton variables, clauses that are not together) and the
 * calls to predicates that nothing defines. Hover and completion ask the same
 * instance about the program's own predicates, the built-ins and the library.
 * The last document's instance is kept, and the next change replaces it.
 */
import {
  type CompletionItem,
  type Diagnostic,
  type Document,
  type Position,
  serve,
} from "@paidia/worker";
import { fromOffset, type Range, splitLines } from "./positions.ts";
import { arity, wordAt } from "./lexical.ts";
import RUNNER from "./runner.pl?raw";
import { siteLibraries } from "./site.ts";
import { boot, fresh, type Instance } from "./swipl.ts";

const MAIN = "/work/main.pl";

interface Note {
  severity: "error" | "warning";
  code: string;
  message: string;
  from: number;
  to: number;
  names: string[];
}

interface Loaded {
  notes: Note[];
}

interface Undefined {
  calls: { name: string; arity: number; module: string; from: number; to: number }[];
}

interface Analysis {
  text: string;
  prolog: Instance;
  diagnostics: Diagnostic[];
}

/** A diagnostic from a note SWI-Prolog made while loading. */
function fromNote(lines: string[], note: Note): Diagnostic[] {
  const severity = note.severity === "error" ? 1 : 2;
  const start = fromOffset(lines, note.from);
  const first = start.line;
  const lineText = lines[first] ?? "";
  const make = (r: Range, message: string): Diagnostic => ({
    range: r,
    severity,
    message,
    source: "swipl",
    code: note.code,
  });
  // The message without its location, which the editor shows by itself.
  const text = note.message.replace(/^main\.pl:\d+:(?:\d+:)?\s*/, "");

  if (note.code === "singletons" && note.names.length > 0) {
    const out: Diagnostic[] = [];
    for (const name of note.names) {
      const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])${name}(?![\\p{L}\\p{N}_])`, "u");
      const last = fromOffset(lines, note.to).line;
      for (let line = first; line <= last; line++) {
        const found = pattern.exec(lines[line] ?? "");
        if (!found) continue;
        out.push(
          make(
            {
              start: { line, character: found.index },
              end: { line, character: found.index + name.length },
            },
            `Singleton variable ${name}: it is used once. Write _${name} or _ if that is meant.`,
          ),
        );
        break;
      }
    }
    if (out.length > 0) return out;
  }
  if (note.code === "syntax") {
    const token = /^(?:[\p{L}\p{N}_]+|\s+|.)/u.exec(lineText.slice(start.character))?.[0] ?? "";
    const width = Math.max(1, token.trim().length === 0 ? 1 : token.length);
    const character = Math.min(start.character, Math.max(0, lineText.length - 1));
    return [
      make(
        { start: { line: first, character }, end: { line: first, character: character + width } },
        text,
      ),
    ];
  }
  // The clause's first atom: the predicate a warning is about.
  const head = /^\s*([\p{L}_][\p{L}\p{N}_]*)/u.exec(lineText);
  if (head && note.code !== "other") {
    const character = lineText.indexOf(head[1] as string, start.character);
    return [
      make(
        {
          start: { line: first, character },
          end: { line: first, character: character + (head[1] as string).length },
        },
        text,
      ),
    ];
  }
  return [make({ start, end: { line: first, character: lineText.length } }, text)];
}

let analysed: Promise<Analysis> | undefined;
let analysedText: string | undefined;

function analyse(document: Document): Promise<Analysis> {
  if (analysed && analysedText === document.text) return analysed;
  const text = document.text;
  analysedText = text;
  analysed = (async () => {
    const prolog = await fresh({ [MAIN]: text }, { write: () => {} });
    const loaded = prolog.call("load", "check", [MAIN]) as Loaded;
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

serve({
  name: "swipl",
  diagnose: async (document) => (await analyse(document)).diagnostics,

  hover: async (document, at: Position) => {
    const lines = splitLines(document.text);
    const line = lines[at.line] ?? "";
    const word = wordAt(line, at.character);
    if (!word) return null;
    const name = line.slice(word.start, word.end);
    // Variables and numbers are not predicates.
    if (!/^[\p{Ll}]|^[#$&*+\-./:<=>?@^~\\]/u.test(name)) return null;
    // A call's arity is its arguments'; a name alone matches every arity.
    let arities = -1;
    if (line[word.end] === "(") {
      const offset = lines.slice(0, at.line).reduce((n, l) => n + l.length + 1, 0) + word.end;
      arities = arity(document.text.replace(/\r\n?/g, "\n"), offset) ?? -1;
    }
    const { prolog } = await analyse(document);
    const answer = prolog.call("hover", name, arities) as { items: Described[] } | undefined;
    if (!answer || answer.items.length === 0) return null;
    return answer.items.map(describe).join("\n\n");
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
(
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground.starting(boot(RUNNER, site));
