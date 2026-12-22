/**
 * The language worker of the Twelf package. Twelf checks the text after each change (`outline` of
 * sml/paidia.sml): the diagnostics are its own, and hover, completion and go to definition know the
 * constants it declared, with their types as it reconstructed them.
 *
 * A search may never end, so nothing searches here: a `%query` is only checked for its types, and a
 * `%solve` or a `%prove` is left out. What needs a constant that a `%solve` defines is checked by
 * Run alone, and a note says so.
 */
import { type CompletionItem, type Diagnostic, type Position, serve } from "@paidia/worker";
import { loadTwelf, run } from "./engine.ts";
import { code, diagnostic, solvedNames, stopped } from "./messages.ts";
import { type Constant, meaning, nameAt, outline } from "./outline.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** Twelf's keywords, and a line about each. */
const KEYWORDS: [label: string, detail: string][] = [
  ["type", "the kind of types"],
  ["%name", "names for the variables of a family"],
  ["%infix", "an infix operator: `%infix left 10 plus.`"],
  ["%prefix", "a prefix operator"],
  ["%postfix", "a postfix operator"],
  ["%abbrev", "an abbreviation, expanded at once"],
  ["%query", "searches for solutions: `%query expected tries A.`"],
  ["%querytabled", "a query with tabled families"],
  ["%tabled", "keeps the answers of a family in a table"],
  ["%solve", "defines a constant by a search: `%solve c : A.`"],
  ["%define", "names a part of the solution of a `%solve`"],
  ["%mode", "inputs `+` and outputs `-` of a family"],
  ["%block", "a block of variables for `%worlds`"],
  ["%worlds", "the contexts a family is used in"],
  ["%unique", "checks that the inputs determine the outputs"],
  ["%terminates", "checks that a search ends"],
  ["%reduces", "checks that an output is smaller than an input"],
  ["%covers", "checks that every input has a case"],
  ["%total", "checks that a relation is a total function: a proof of a theorem"],
  ["%theorem", "states a theorem for `%prove`"],
  ["%prove", "searches for a proof of a theorem"],
  ["%establish", "a `%prove` whose result is not used for later proofs"],
  ["%freeze", "lets nothing be added to a family"],
  ["%deterministic", "keeps the first solution alone"],
  ["%clause", "a definition that a search may use"],
  ["%sig", "a signature with a name"],
  ["%struct", "a structure"],
  ["%open", "makes the names of a structure available"],
  ["%use", "a constraint domain: `%use equality/rationals.`"],
];

const KIND = { constant: 21, family: 7, variable: 6, keyword: 14 };

const fence = (text: string) => `\`\`\`twelf\n${text}\n\`\`\``;

/** Whether a declaration is of a type or a type family. */
const isFamily = ({ declaration }: Constant) => /(?:^|[\s.])type\.$/.test(declaration);

function start(module: WebAssembly.Module) {
  /** Each open document: its text, its constants, and those that completion offers. */
  const open = new Map<string, { text: string; constants: Constant[]; offered: Constant[] }>();

  serve({
    name: "twelf",
    capabilities: {
      completionProvider: { triggerCharacters: ["%", "."] },
      definitionProvider: true,
    },

    diagnose: async ({ uri, text }) => {
      const constants: Constant[] = [];
      const found: Diagnostic[] = [];
      const solved = solvedNames(text);
      const constant = outline(text);
      // The declaration that waits for a `%solve`, by the line it ends on.
      let waits: number | undefined;
      const end = await run(
        module,
        "outline",
        text,
        (message) => {
          // The prover also prints marks of its progress.
          if (!message.error) return;
          for (const d of diagnostic(text, message)) {
            const missing = /Undeclared (?:identifier|constant)\s+(\S+)/.exec(d.message)?.[1];
            if (missing !== undefined && solved.has(missing.split(".").at(-1) ?? "")) {
              waits = message.line;
              found.push({
                ...d,
                severity: 3,
                message: `\`${missing}\` comes from a \`%solve\`, which searches only when you run the signature. From here on only a run checks it.`,
              });
            } else if (message.line !== waits || !d.message.startsWith("Ambiguous")) found.push(d);
          }
        },
        0,
        (entry) => {
          const known = constant(entry);
          if (known) constants.push(known);
        },
      );
      if ("stopped" in end) found.push(stopped(text, end.stopped, end.line));
      // An error hides the constants after it: completion still offers the ones known before.
      const names = new Set(constants.map((c) => c.name));
      const before = "status" in end && end.status === "ok" ? [] : (open.get(uri)?.offered ?? []);
      open.set(uri, {
        text,
        constants,
        offered: [...constants, ...before.filter((c) => !names.has(c.name))],
      });
      return found;
    },

    hover: ({ uri, text }, at) => {
      const found = nameAt(code(text).split("\n")[at.line] ?? "", at.character);
      const constants = open.get(uri)?.constants ?? [];
      const known = found && meaning(constants, found.name, { ...at, character: found.end });
      return known ? fence(known.declaration) : null;
    },

    completion: ({ uri, text }, at): CompletionItem[] => {
      const line = (code(text).split("\n")[at.line] ?? "").padEnd(at.character);
      const lineText = text.split("\n")[at.line] ?? "";
      const typed = /[^\s:()[\]{}"]*$/.exec(lineText.slice(0, at.character))?.[0] ?? "";
      const start = at.character - typed.length;
      // Nothing in a comment, which `code` blanked.
      if (typed && !typed.startsWith("%") && line.slice(start, at.character).trim() === "")
        return [];
      const range = { start: { line: at.line, character: start }, end: at };
      const item = (label: string, kind: number, detail?: string): CompletionItem => ({
        label,
        kind,
        ...(detail ? { detail } : {}),
        textEdit: { range, newText: label },
      });
      const constants = open.get(uri)?.offered ?? [];
      const seen = new Set(constants.map((c) => c.name));
      const variables = new Set(
        [...code(text).matchAll(/(?<![^\s()[\]{}:.])[A-Z_a-z][^\s:.()[\]{}%"]*/g)]
          .map(([name]) => name)
          .filter((name) => name !== typed && name !== "type" && name !== "_" && !seen.has(name)),
      );
      return [
        ...[...new Map(constants.map((c) => [c.name, c])).values()].map((c) =>
          item(c.name, isFamily(c) ? KIND.family : KIND.constant, c.declaration),
        ),
        ...[...variables].map((name) => item(name, KIND.variable)),
        ...KEYWORDS.map(([label, detail]) => item(label, KIND.keyword, detail)),
      ];
    },

    requests: {
      "textDocument/definition": (params) => {
        const { textDocument, position } = params as {
          textDocument: { uri: string };
          position: Position;
        };
        const document = open.get(textDocument.uri);
        if (!document) return null;
        const found = nameAt(
          code(document.text).split("\n")[position.line] ?? "",
          position.character,
        );
        const known =
          found && meaning(document.constants, found.name, { ...position, character: found.end });
        if (!known?.start) return null;
        const name = known.name.split(".").at(-1) ?? known.name;
        return {
          uri: textDocument.uri,
          range: {
            start: known.start,
            end: { line: known.start.line, character: known.start.character + name.length },
          },
        };
      },
    },
  });
}

world.starting(loadTwelf().then(start));
