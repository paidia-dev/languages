/**
 * The language worker of the jq package: jq's own compiler for the
 * diagnostics (`pg_check`: it compiles the filter and runs nothing), and
 * hover, completion and definitions from jq's functions (`functions.json`),
 * its syntax (syntax.ts) and what the filter defines (scan.ts).
 */
import { type CompletionItem, type Position, serve } from "@paidia/worker";
import type { Builtin } from "./builtins.ts";
import { checker } from "./engine.ts";
import { asArgument, readMessages } from "./messages.ts";
import { definitionOf, offsetAt, rangeOf, scan, tokenAt } from "./scan.ts";
import { FORMATS, SYNTAX, VARIABLES } from "./syntax.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** LSP's completion item kinds. */
const FUNCTION = 3;
const VARIABLE = 6;
const KEYWORD = 14;
const CONSTANT = 21;

const ERROR = 1;
const WARNING = 2;

const card = (code: string, text: string) => `\`\`\`jq\n${code}\n\`\`\`\n${text}`;

async function start() {
  const [module, functions] = await Promise.all([
    fetch("jq.wasm")
      .then((r) => r.arrayBuffer())
      .then((bytes) => WebAssembly.compile(bytes)),
    fetch("functions.json").then((r) => r.json() as Promise<Builtin[]>),
  ]);
  const check = checker(module);
  const builtins = new Map(functions.map((f) => [f.name, f]));
  /** What hover says of each word that is not the filter's own. */
  const cards = new Map([
    ...functions.map((f) => [f.name, card(f.signatures.join("\n"), f.summary)] as const),
    ...SYNTAX.map(([word, use, text]) => [word, card(use, text)] as const),
    ...[...FORMATS, ...VARIABLES].map(([word, text]) => [word, card(word, text)] as const),
  ]);
  /** The open documents, for the requests that name one by its URI alone. */
  const open = new Map<string, string>();

  serve({
    name: "jq",
    capabilities: {
      completionProvider: { triggerCharacters: ["$", "@"] },
      definitionProvider: true,
    },
    diagnose: ({ uri, text }) => {
      open.set(uri, text);
      const messages = check(asArgument(text).argument).join("\n");
      return readMessages(messages, text).map(({ message, range }) => {
        // `--arg` may define it, and the arguments are not known here.
        const variable = /^(\$\w+) is not defined$/.exec(message)?.[1];
        return {
          range,
          severity: variable ? WARNING : ERROR,
          source: "jq",
          message: variable
            ? `${message} here; \`--arg ${variable.slice(1)} value\` in the arguments defines it`
            : message,
        };
      });
    },

    hover: ({ text }, position) => {
      const scanned = scan(text);
      const token = tokenAt(scanned, offsetAt(text, position));
      if (!token || token.kind === "text" || token.kind === "field") return null;
      const defined = definitionOf(scanned, token);
      if (defined) return card(defined.source, "Defined in this filter.");
      return cards.get(token.text) ?? null;
    },

    completion: ({ text }, position): CompletionItem[] => {
      const scanned = scan(text);
      const offset = offsetAt(text, position);
      const token = tokenAt(scanned, offset);
      const inside = token && token.from < offset ? token : undefined;
      // The fields are the input's, which the editor does not have.
      if (inside?.kind === "field" || (inside?.kind === "text" && offset < inside.to)) return [];
      if (inside?.kind === "text" && inside.text.startsWith("#")) return [];
      const from = inside && inside.kind !== "symbol" ? inside.from : offset;
      const sigil = /^[$@]/.exec(text.slice(from === offset ? offset - 1 : from))?.[0];
      const start = sigil && from === offset ? offset - 1 : from;
      const range = { start: rangeOf(text, start, start).start, end: position };
      const item = (label: string, kind: number, more: Partial<CompletionItem>) => ({
        label,
        kind,
        textEdit: { range, newText: label },
        ...more,
      });
      const note = (value: string) => ({ documentation: { kind: "markdown" as const, value } });
      const own = (kind: "name" | "variable") => [
        ...new Map(
          scanned.definitions
            .filter((d) => d.kind === kind && d.from < start)
            .map((d) => [d.text, d]),
        ).values(),
      ];
      if (sigil === "@") return FORMATS.map(([word, t]) => item(word, CONSTANT, note(t)));
      if (sigil === "$")
        return [
          ...own("variable").map((d) => item(d.text, VARIABLE, { detail: d.source })),
          ...VARIABLES.map(([word, t]) => item(word, VARIABLE, note(t))),
        ];
      return [
        ...own("name").map((d) => item(d.text, FUNCTION, { detail: d.source })),
        ...[...builtins.values()].map((f) =>
          item(f.name, FUNCTION, { detail: f.signatures.join(", "), ...note(f.summary) }),
        ),
        ...SYNTAX.filter(([word]) => /^\w+$/.test(word)).map(([word, use, t]) =>
          item(word, KEYWORD, { detail: use, ...note(t) }),
        ),
      ];
    },

    requests: {
      "textDocument/definition": (params) => {
        const { textDocument, position } = params as {
          textDocument: { uri: string };
          position: Position;
        };
        const text = open.get(textDocument.uri);
        if (text === undefined) return null;
        const scanned = scan(text);
        const token = tokenAt(scanned, offsetAt(text, position));
        const defined = token && definitionOf(scanned, token);
        return defined
          ? { uri: textDocument.uri, range: rangeOf(text, defined.from, defined.to) }
          : null;
      },
    },
  });
}

world.starting(start());
