/**
 * What a ledger says, as items: the balances of its accounts, the postings of one, the answers to its
 * queries, and its errors at their places. rustledger computes all of it. A sum is a query to it, and
 * an amount stays as it writes it.
 */
import type { Item, Range } from "@paidia/protocol";
import type { Diagnostic } from "@paidia/worker";
import type { LedgerError, ParsedLedger, Position, Result, Value } from "@rustledger/wasm";
import { Columns } from "../columns.ts";
import { type Cell, MAX_ROWS, note, rowsOf } from "../show.ts";

const NO_BREAK = "\u00a0";

/** Not broken at the end of a line, where a number would lose its currency. */
const amount = ({ units, cost }: Position): string =>
  `${units.number} ${units.currency}${cost ? ` {${cost.number} ${cost.currency}}` : ""}`.replaceAll(
    " ",
    NO_BREAK,
  );

/** A value as the ledger writes it. */
function cell(value: Value): Cell {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(cell).join(", ");
  if ("positions" in value) return value.positions.map(amount).join(", ");
  return amount("units" in value ? value : { units: value });
}

const table = (columns: string[], rows: { cells: Cell[]; range: Range | null }[]): Item => ({
  kind: "application/vnd.playground.table+json",
  data: {
    columns,
    rows: rows.map((row) => row.cells),
    ranges: rows.map((row) => row.range),
  },
});

/** The place of a line: the whole of it, without the spaces before. */
export function lineOf(lines: readonly string[], line: number): Range {
  const words = lines[line] ?? "";
  return {
    start: { line, character: words.length - words.trimStart().length },
    end: { line, character: words.trimEnd().length },
  };
}

/** The answer to a query. A row of one that selects `lineno` stands for that line of the ledger. */
export function answer(text: string, { columns, rows: all }: Result, hidden?: string): Item[] {
  const lines = text.split("\n");
  const rows = all.slice(0, MAX_ROWS);
  const line = columns.indexOf("lineno");
  const shown = columns.map((_, i) => i).filter((i) => columns[i] !== hidden);
  const answers = table(
    shown.map((i) => columns[i] ?? ""),
    rows.map((row) => {
      const at = row[line];
      return {
        cells: shown.map((i) => cell(row[i] ?? null)),
        range: typeof at === "number" ? lineOf(lines, at - 1) : null,
      };
    }),
  );
  return [answers, ...rowsOf(rows.length, all.length, false).map((said) => note(said))];
}

/** The line of each thing that the ledger names, such as `open Assets:Bank` or `query "food"`. */
export function named(text: string, ledger: ParsedLedger): Map<string, Range> {
  const lines = text.split("\n");
  return new Map(
    ledger.getDocumentSymbols().map(({ name, range }) => [name, lineOf(lines, range.start_line)]),
  );
}

export interface Account {
  account: string;
  /** What it holds with those below it, by the currency. */
  held: Map<string, string>;
}

/** Each account and those above it, by keys that stand in the order of Beancount: Assets first, Expenses last. */
export function accounts(ledger: ParsedLedger): Map<string, Account> {
  const all = new Map<string, Account>();
  for (let depth = 1, deeper = true; deeper; depth++) {
    deeper = false;
    const { rows: level } = ledger.query(
      `SELECT account_sortkey(root(account, ${depth})) AS key, root(account, ${depth}) AS name, units(sum(position)) GROUP BY key, name`,
    );
    for (const [key, account, sum] of level as [string, string, { positions: Position[] }][]) {
      if (all.has(key)) continue;
      deeper = true;
      const held = sum.positions.map(({ units }) => [units.currency, units.number] as const);
      all.set(key, { account, held: new Map(held) });
    }
  }
  return all;
}

/** The currencies that these accounts hold, those of the option `operating_currency` first. */
export function currenciesOf(ledger: ParsedLedger, all: readonly Account[]): string[] {
  const held = new Set(all.flatMap((one) => [...one.held.keys()]));
  const first = ledger.getOptions().operating_currencies.filter((currency) => held.has(currency));
  return [...new Set([...first, ...held])];
}

/** Each account under the one above it, with what it holds: a column for each currency. */
export function balances(text: string, ledger: ParsedLedger): Item {
  const lines = named(text, ledger);
  const all = accounts(ledger);
  const currencies = currenciesOf(ledger, [...all.values()]);
  // An account stands before those below it, whatever sign their names have.
  const order = (key: string) => key.replaceAll(":", "\0");
  const sorted = [...all].sort(([a], [b]) => (order(a) < order(b) ? -1 : 1));
  return table(
    ["account", ...currencies],
    sorted.map(([, { account, held }]) => {
      const parts = account.split(":");
      return {
        cells: [
          NO_BREAK.repeat(2 * (parts.length - 1)) + (parts.at(-1) ?? ""),
          ...currencies.map((currency) => held.get(currency) ?? ""),
        ],
        range: lines.get(`open ${account}`) ?? null,
      };
    }),
  );
}

/** The account that the cursor's line is about: the one at the cursor, else the line's first. */
function accountAt(text: string, { line, character }: Range["start"], known: Set<Value>) {
  const accounts = [...(text.split("\n")[line] ?? "").matchAll(/[^\s"]+:[^\s"]+/g)].filter(
    ([name]) => known.has(name),
  );
  const at = accounts.find((m) => m.index <= character && character <= m.index + m[0].length);
  return (at ?? accounts[0])?.[0];
}

/** The postings of the account at the cursor, with what it holds after each; without one, all. */
export function journal(text: string, ledger: ParsedLedger, cursor?: Range["start"]): Item[] {
  const known = new Set(ledger.query("SELECT DISTINCT account").rows.map(([name]) => name ?? null));
  const account = cursor && accountAt(text, cursor, known);
  if (!account) {
    const all = "SELECT date, payee, narration, account, position, lineno";
    return answer(text, ledger.query(all), "lineno");
  }
  const one = `SELECT date, payee, narration, position, balance, lineno WHERE account = '${account}'`;
  return [note(account), ...answer(text, ledger.query(one), "lineno")];
}

/** The errors of a ledger at their places. */
export function diagnostics(text: string, errors: readonly LedgerError[]): Diagnostic[] {
  const lines = text.split("\n");
  const columns = new Columns(text);
  return errors.map((error) => diagnostic(lines, columns, error));
}

/** An error at an account that it names, else at the first line of what it is about. */
function diagnostic(all: readonly string[], columns: Columns, error: LedgerError): Diagnostic {
  const { message, code, hint, severity } = error;
  const line = (error.line ?? 1) - 1;
  const lines = all.slice(line, error.end_line ?? line + 1);
  const start = columns.toUnits({ line, character: (error.column ?? 1) - 1 });
  const end =
    error.end_line === error.line && error.end_column
      ? columns.toUnits({ line, character: error.end_column - 1 })
      : { line, character: lines[0]?.trimEnd().length ?? 0 };
  let range = { start, end };
  const account = code?.startsWith("E1") ? /\baccount (\S+)/i.exec(message)?.[1] : undefined;
  const at = account ? lines.findIndex((words) => words.split(/\s+/).includes(account)) : -1;
  if (account && at >= 0) {
    const character = lines[at]?.indexOf(account) ?? 0;
    range = {
      start: { line: line + at, character },
      end: { line: line + at, character: character + account.length },
    };
  }
  return {
    range,
    severity: severity === "error" ? 1 : 2,
    source: "rustledger",
    ...(code ? { code } : {}),
    message: hint ? `${message}\n${hint}` : message,
  };
}
