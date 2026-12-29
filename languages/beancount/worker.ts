/**
 * The worker of the Beancount package: rustledger, an implementation of Beancount, behind the host's
 * messages. It reads a ledger once for the editor and the outputs, and nothing in it runs without an end.
 */
import type { Item, Range } from "@paidia/protocol";
import {
  type CompletionItem,
  type Position,
  type ProduceContext,
  serve,
  type Server,
  type TextDocument,
} from "@paidia/worker";
import { bqlCompletions, initSync, ParsedLedger, type Place } from "@rustledger/wasm";
import { note } from "../show.ts";
import { expenses } from "./expenses.ts";
import { answer, balances, diagnostics, journal, named } from "./ledger.ts";

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";
const NO_QUERY = `The ledger asks nothing. A query is a line of it:
2026-01-01 query "food" "SELECT date, payee, position WHERE account ~ 'Food'"`;

const rangeOf = (at: Place): Range => ({
  start: { line: at.start_line, character: at.start_character },
  end: { line: at.end_line, character: at.end_character },
});

/** LSP's numbers for what rustledger offers. */
const KINDS: Record<string, number> = {
  keyword: 14,
  function: 3,
  column: 5,
  operator: 24,
  account: 7,
  accountsegment: 9,
  currency: 21,
};

let last: { text: string; ledger: ParsedLedger } | undefined;
/** The ledger of a text, read once. */
function read({ text }: { text: string }): ParsedLedger {
  if (last?.text !== text) {
    last?.ledger.free();
    last = { text, ledger: new ParsedLedger(text) };
  }
  return last.ledger;
}

const errors = (document: TextDocument) => diagnostics(document.text, read(document).getErrors());

function completion(document: TextDocument, position: Position): CompletionItem[] {
  const { line, character } = position;
  const lines = document.text.split("\n").slice(0, line + 1);
  const before = (lines.pop() ?? "").slice(0, character);
  /** Items in the place of what is typed of a word. */
  const items = (
    typed: RegExp,
    offered: [text: string, kind: string, detail: string | undefined][],
  ) => {
    const from = character - (typed.exec(before)?.[0].length ?? 0);
    return offered.map(([text, kind, detail]) => ({
      label: text.trim(),
      kind: KINDS[kind] ?? 1,
      ...(detail ? { detail } : {}),
      textEdit: {
        range: { start: { line, character: from }, end: position },
        newText: text,
      },
    }));
  };
  const query = /\squery\s+"[^"]*"\s+"([^"]*)$/.exec([...lines, before].join("\n"))?.[1];
  if (query !== undefined) {
    const word = /\w*$/;
    const { completions } = bqlCompletions(query.replace(word, ""), query.replace(word, "").length);
    return items(
      word,
      completions
        .filter(({ category }) => category !== "operator")
        .map(({ text, category, description }) => [text, category, description]),
    );
  }
  const { completions, context } = read(document).getCompletions(line, character);
  return items(
    context === "inside_string" ? /[^"]*$/ : /[^\s":#^]*$/,
    completions.map(({ label, kind, detail, insert_text }) => [insert_text ?? label, kind, detail]),
  );
}

function produce(
  { document }: ProduceContext,
  show: (text: string, ledger: ParsedLedger) => Item[],
): { status: "ok" | "error"; items: Item[] } {
  const wrong = errors(document).filter(({ severity }) => severity === 1);
  const ledger = read(document);
  // One with an entry that it cannot read answers no query.
  const readable = ledger.query("SELECT date LIMIT 1").columns.length > 0;
  const items = readable ? show(document.text, ledger) : [];
  if (wrong.length > 0) items.push({ kind: DIAGNOSTICS, data: wrong });
  return { status: items.some(({ kind }) => kind === DIAGNOSTICS) ? "error" : "ok", items };
}

/** The answer to the page's own query, or to each that the ledger has, under its name. */
function queries(text: string, ledger: ParsedLedger, own: string): Item[] {
  const asked = own
    ? [{ name: "", query: own }]
    : ledger
        .getDirectives()
        .filter(({ type }) => type === "query")
        .map(({ name = "", query_string: query = "" }) => ({ name, query }));
  if (asked.length === 0) return [note(NO_QUERY)];
  const lines = named(text, ledger);
  return asked.flatMap(({ name, query }) => {
    const result = ledger.query(query);
    const [error] = result.columns.length === 0 ? result.errors : [];
    const range = lines.get(`query "${name}"`);
    const said = !error
      ? answer(text, result)
      : range
        ? [{ kind: DIAGNOSTICS, data: [{ range, severity: 1, message: error.message }] }]
        : [note(error.message)];
    return [...(name ? [note(name)] : []), ...said];
  });
}

const server: Server = {
  name: "rustledger",
  diagnose: errors,
  hover: (document, { line, character }) =>
    read(document).getHoverInfo(line, character)?.contents ?? null,
  completion,
  requests: {
    "textDocument/definition": ({ position: { line, character } }, _, document) => {
      const at = read(document).getDefinition(line, character);
      return at && { uri: document.uri, range: { start: at, end: at } };
    },
    "textDocument/references": ({ position: { line, character } }, _, document) =>
      (read(document).getReferences(line, character)?.references ?? []).map(({ range }) => ({
        uri: document.uri,
        range: rangeOf(range),
      })),
    "textDocument/formatting": (_params, _, document) => {
      const { formatted } = read(document).format();
      const end = { line: document.text.split("\n").length, character: 0 };
      return formatted === null || formatted === document.text
        ? []
        : [{ range: { start: { line: 0, character: 0 }, end }, newText: formatted }];
    },
  },
  produce: {
    balances: (ctx) => produce(ctx, (text, ledger) => [balances(text, ledger)]),
    expenses: (ctx) => produce(ctx, expenses),
    journal: (ctx) => produce(ctx, (text, ledger) => journal(text, ledger, ctx.range?.start)),
    query: (ctx) =>
      produce(ctx, (text, ledger) =>
        queries(text, ledger, String((ctx.args as { query?: string } | undefined)?.query ?? "")),
      ),
  },
};

serve(
  WebAssembly.compileStreaming(fetch("rustledger_wasm_bg.wasm")).then((module) => {
    initSync({ module });
    return server;
  }),
);
