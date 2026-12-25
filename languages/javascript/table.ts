/**
 * What `console.table` shows, as Node.js draws it: a row for each element or property, a column for each
 * property that they have, and `Values` for those that are no object. A large one is cut, as `console.log`
 * cuts a long list: a result that the host refuses for its size would end the run.
 */
import { inspect } from "./inspect.ts";

type Cell = string | number | boolean | null;

/** The data of the framework's table item. */
export interface Table {
  columns: string[];
  rows: Cell[][];
}

/** What a table holds at most: the rows, the columns, the characters of a cell or a name, and those of all. */
const MOST = { rows: 10_000, columns: 100, cell: 1000, all: 1_000_000 };

const cut = (text: string): string =>
  text.length > MOST.cell ? `${text.slice(0, MOST.cell).replace(/[\uD800-\uDBFF]$/, "")}…` : text;

const cell = (value: unknown): Cell =>
  typeof value === "boolean" || Number.isFinite(value)
    ? (value as Cell)
    : cut(typeof value === "string" ? value : inspect(value));

const more = (all: number, shown: number, what: string): string[] =>
  all > shown ? [`${all - shown} more ${what}${all - shown > 1 ? "s" : ""}`] : [];

/** A table as lines of text, where none can be drawn. */
export const textOf = ({ columns, rows }: Table): string =>
  [columns, ...rows].map((row) => row.map((c) => c ?? "").join("\t")).join("\n");

/**
 * The table, and what it leaves out, if it does. `only` names the columns to show, if the program does;
 * `printed` gives the text of a value that the program's language prints in its own way, and any other as it is.
 */
export function tableOf(
  data: object,
  only?: readonly string[],
  printed: (value: unknown) => unknown = (value) => value,
): { table: Table; left?: string } {
  const map = data instanceof Map;
  // Their elements have no name, and are shown whole.
  const unnamed = map || data instanceof Set;
  const keys = unnamed ? [] : Object.keys(data);
  const size = unnamed ? data.size : keys.length;
  const entries: [string, unknown, Cell?][] = map
    ? [...data].slice(0, MOST.rows).map(([key, value], at) => [`${at}`, value, cell(printed(key))])
    : unnamed
      ? [...data].slice(0, MOST.rows).map((value, at) => [`${at}`, value])
      : keys.slice(0, MOST.rows).map((key) => [key, (data as Record<string, unknown>)[key]]);

  const names = new Set<string>(only);
  let values = false;
  const read = entries.map(([index, given, key]) => {
    const value = printed(given);
    const parts = Object(value) === value && !unnamed ? (value as object) : undefined;
    if (parts === undefined) values = true;
    else if (only === undefined) for (const name of Object.keys(parts)) names.add(name);
    return { index: /^\d{1,15}$/.test(index) ? Number(index) : cut(index), key, value, parts };
  });
  const columns = [...names].slice(0, MOST.columns);
  const rows: Cell[][] = [];
  let characters = 0;
  for (const { index, key, value, parts } of read) {
    const row = [
      index,
      ...(map ? [key ?? null] : []),
      ...columns.map((name) =>
        parts !== undefined && Object.hasOwn(parts, name)
          ? cell(printed((parts as Record<string, unknown>)[name]))
          : null,
      ),
      ...(values ? [parts === undefined ? cell(value) : null] : []),
    ];
    characters += row.reduce<number>((sum, one) => sum + `${one}`.length, 0);
    if (characters > MOST.all) break;
    rows.push(row);
  }
  const left = [
    ...more(size, rows.length, "row"),
    ...more(names.size, columns.length, "column"),
  ].join(", ");
  return {
    table: {
      columns: [
        unnamed ? "(iteration index)" : "(index)",
        ...(map ? ["Key"] : []),
        ...columns.map(cut),
        ...(values ? ["Values"] : []),
      ],
      rows,
    },
    ...(left === "" ? {} : { left }),
  };
}
