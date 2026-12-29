/**
 * The worker of the DBML package: DBML's own compiler reads the text and answers the editor, its exporters
 * write the SQL, and Graphviz draws the tables. All take a few milliseconds, so one worker does it.
 */
import Mssql from "@dbml/core/mssql";
import Mysql from "@dbml/core/mysql";
import Oracle from "@dbml/core/oracle";
import Postgres from "@dbml/core/postgres";
import type { Model, MonacoPosition, MonacoRange, Place } from "@dbml/parse";
import { offsetAt, type Position, positionAt, type Range } from "@paidia/protocol";
import { type CompletionItem, serve, type TextDocument } from "@paidia/worker";
import { areasOf } from "../areas.ts";
import { onPage, parts, run } from "../dot/graphviz.ts";
import {
  database,
  diagnostics,
  graphOf,
  inWords,
  labelOf,
  placesOf,
  read,
  shownOf,
} from "./schema.ts";

declare const __DBML_VERSION__: string;

const EXPORTERS = { postgresql: Postgres, mysql: Mysql, mssql: Mssql, oracle: Oracle };

/** Monaco's kinds of completion that DBML uses, as LSP numbers them. */
const KINDS: Record<number, CompletionItem["kind"]> = {
  3: 5,
  9: 10,
  13: 12,
  15: 13,
  17: 14,
  24: 25,
};
/** Monaco's `insertTextRules` for a text with places to fill in. */
const AS_SNIPPET = 4;

/** DBML's services are made for Monaco: they take its positions, and of a model this. */
const model = (text: string): Model => ({
  uri: "/main.dbml",
  getOffsetAt: (at) => offsetAt(text, { line: at.lineNumber - 1, character: at.column - 1 }),
});
const inMonaco = ({ line, character }: Position) => ({
  lineNumber: line + 1,
  column: character + 1,
});
const fromMonaco = (range: MonacoRange): Range => ({
  start: { line: range.startLineNumber - 1, character: range.startColumn - 1 },
  end: { line: range.endLineNumber - 1, character: range.endColumn - 1 },
});

/** What DBML says of the name at the cursor. It takes the one before it, so a name after it is asked from within. */
function places(
  text: string,
  { line, character }: Position,
  ask: (model: Model, at: MonacoPosition) => Place | Place[],
): Range[] {
  const within = /[\w"]/.test(text[offsetAt(text, { line, character })] ?? "") ? 1 : 0;
  const found = ask(model(text), inMonaco({ line, character: character + within }));
  return [found].flat().map(({ range }) => fromMonaco(range));
}

/** The place of the table, column or enum that the name at the cursor stands for. */
const definition = ({ text }: TextDocument, position: Position): Range | undefined =>
  places(text, position, (...at) =>
    read(text).services.definitionProvider.provideDefinition(...at),
  )[0];

const uses = ({ text }: TextDocument, position: Position): Range[] =>
  places(text, position, (...at) => read(text).services.referenceProvider.provideReferences(...at));

serve({
  name: "dbml",
  version: __DBML_VERSION__,
  capabilities: {
    completionProvider: { triggerCharacters: [".", ":", " ", "[", ",", "(", ">", "<", "-", "~"] },
    codeActionProvider: { codeActionKinds: ["quickfix"] },
  },
  diagnoseAfter: 100,
  diagnose: ({ text }) => diagnostics(read(text)),
  hover: (document, position) => {
    const range = definition(document, position);
    if (!range) return null;
    const { text } = document;
    const named = text.slice(offsetAt(text, range.start), offsetAt(text, range.end));
    return `\`\`\`dbml\n${named}\n\`\`\``;
  },
  completion: ({ text }, position) =>
    read(text)
      .services.autocompletionProvider.provideCompletionItems(model(text), inMonaco(position))
      .suggestions.map(({ label, insertText, insertTextRules = 0, kind, sortText }) => ({
        ...{ label, insertText, kind: KINDS[kind] ?? 1 },
        ...(sortText && { sortText }),
        ...(insertTextRules & AS_SNIPPET && { insertTextFormat: 2 as const }),
      })),
  requests: {
    "textDocument/definition": ({ position }, _signal, document) => {
      const range = document && definition(document, position);
      return range ? { uri: document.uri, range } : null;
    },
    "textDocument/references": ({ position }, _signal, document) =>
      document ? uses(document, position).map((range) => ({ uri: document.uri, range })) : [],
    "textDocument/documentHighlight": ({ position }, _signal, document) =>
      document ? uses(document, position).map((range) => ({ range })) : [],
    "textDocument/codeAction": ({ range }, _signal, document) => {
      if (!document) return null;
      const { text, uri } = document;
      const { found } = read(text);
      const said = diagnostics(read(text));
      const [start, end] = [offsetAt(text, range.start), offsetAt(text, range.end)];
      return found.flatMap(({ quickFixes = [] }, i) => {
        const about = said[i];
        if (!about || offsetAt(text, about.range.start) > end) return [];
        if (offsetAt(text, about.range.end) < start) return [];
        return quickFixes.map(({ title, edits, isPreferred = false }) => ({
          ...{ title, kind: "quickfix", isPreferred, diagnostics: [about] },
          edit: {
            changes: {
              [uri]: edits.map(({ start, end, newText }) => ({
                range: { start: positionAt(text, start), end: positionAt(text, end) },
                newText,
              })),
            },
          },
        }));
      });
    },
  },
  produce: {
    schema: async ({ document }) => {
      const { raw } = read(document.text);
      if (!raw) return wrong(document);
      const shown = shownOf(raw);
      const { title, text } = inWords(shown);
      const { drawn, messages } = await run(graphOf(shown), "dot");
      if (!drawn) throw new Error(messages.map(({ message }) => message).join("\n"));
      const data = onPage(drawn.svg, title);
      const areas = areasOf(
        parts(drawn).map(({ box, name }) => ({
          ...{ box, label: labelOf(shown, name) },
          ranges: placesOf(document.text, raw, name),
        })),
      );
      return { status: "ok", items: [{ kind: "image/svg+xml", data, text, areas }] };
    },
    sql: ({ document, options }) => {
      const { raw } = read(document.text);
      if (!raw) return wrong(document);
      const name = (options["database"] ?? "postgresql") as keyof typeof EXPORTERS;
      const text = EXPORTERS[name].export(database(raw).normalize());
      const kind = "application/vnd.playground.code+json";
      return { status: "ok", items: [{ kind, data: { language: "sql", text }, text }] };
    },
  },
});

const wrong = ({ text }: TextDocument) => ({
  status: "error" as const,
  items: [{ kind: "application/vnd.playground.diagnostics+json", data: diagnostics(read(text)) }],
});
