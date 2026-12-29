/**
 * A DBML text as DBML's own compiler reads it: its messages, its tables as a graph for Graphviz, and the
 * same tables in words.
 */
import Database, { type Endpoint } from "@dbml/core/database";
import {
  Compiler,
  DEFAULT_ENTRY,
  type Diagnostic as Found,
  MemoryProjectLayout,
  type RawDb,
} from "@dbml/parse";
import { positionAt, type Range } from "@paidia/protocol";
import type { Diagnostic } from "@paidia/worker";
import { described } from "../described.ts";
import { count } from "../show.ts";

export interface Read {
  text: string;
  services: ReturnType<Compiler["initMonacoServices"]>;
  found: Found[];
  /** The tables with their places, and what the exporters read: absent while the text has an error. */
  raw?: RawDb;
}

let newest: Read | undefined;

/** The editor asks for one text many times. */
export function read(text: string): Read {
  if (newest?.text === text) return newest;
  const layout = new MemoryProjectLayout();
  layout.setSource(DEFAULT_ENTRY, text);
  const compiler = new Compiler(layout);
  const services = compiler.initMonacoServices();
  const found = services.diagnosticsProvider
    .provideDiagnostics(DEFAULT_ENTRY)
    .sort((a, b) => a.startRow - b.startRow || a.startColumn - b.startColumn);
  const raw = found.some(({ type }) => type === "error")
    ? undefined
    : compiler.parse.rawDb(DEFAULT_ENTRY);
  newest = { text, services, found, ...(raw && { raw }) };
  return newest;
}

const SEVERITY = { error: 1, warning: 2, info: 3 } as const;

export const diagnostics = ({ found }: Read): Diagnostic[] =>
  found.map(({ type, text, explanation, startRow, startColumn, endRow, endColumn }) => ({
    severity: SEVERITY[type],
    source: "DBML",
    message: explanation ? `${text}\n${explanation}` : text,
    range: {
      start: { line: startRow - 1, character: startColumn - 1 },
      end: { line: endRow - 1, character: endColumn - 1 },
    },
  }));

/** The database as DBML's exporters take it, with the columns that a table has from a partial. */
export const database = (raw: object) => new Database(raw);

/** A table or a type; the schema `public` is the one that a text need not name. */
const nameOf = (schema: string | null | undefined, name: string) =>
  schema && schema !== "public" ? `${schema}.${name}` : name;

/** The places of a table: its definition, then the references that name it. */
export const placesOf = (text: string, { tables, refs }: RawDb, table: string): Range[] =>
  [
    ...tables.map((one) => ({ ...one, tableName: one.name })),
    ...refs.flatMap(({ endpoints }) => endpoints),
  ]
    .filter(({ schemaName, tableName }) => nameOf(schemaName, tableName) === table)
    .map(({ token: { start, end } }) => ({
      start: positionAt(text, start.offset),
      end: positionAt(text, end.offset),
    }));

/** What stands at the end of a line, by DBML's sign: an arrow in the crow's foot notation, and words. */
const ENDS: Record<string, { arrow: string; words: string }> = {
  "1": { arrow: "teetee", words: "one" },
  "0..1": { arrow: "teeodot", words: "at most one" },
  "*": { arrow: "crowtee", words: "one or more" },
  "0..*": { arrow: "crowodot", words: "any number" },
};

const endOf = ({ schemaName, tableName, fieldNames, relation }: Endpoint) => ({
  table: nameOf(schemaName, tableName),
  columns: fieldNames,
  many: relation.endsWith("*"),
  ...(ENDS[relation] ?? { arrow: "none", words: relation }),
});

/** A name, or the line of a column, with the note that the text has on it. */
const noted = (what: string, note?: string | null) =>
  note?.trim() ? `${what}: ${note.trim().replace(/\s+/g, " ")}` : what;

/** What the drawing and the words show of a schema. */
export type Shown = ReturnType<typeof shownOf>;

export function shownOf(raw: object) {
  const { schemas } = database(raw).export();
  // From the table with the foreign key, the end that DBML's exporters choose, to the other.
  const references = schemas
    .flatMap(({ refs }) => refs)
    .map(({ endpoints: [first, second] }) => {
      const [a, b] = [endOf(first), endOf(second)];
      return a.many && !b.many ? { from: a, to: b } : { from: b, to: a };
    });
  const tables = schemas.flatMap(({ name: schema, tables }) =>
    tables.map((table) => {
      const name = nameOf(schema, table.name);
      const primary = table.indexes.flatMap(({ pk, columns }) => (pk ? columns : []));
      const foreign = references.filter(({ from, to }) => from.table === name && !to.many);
      const columns = table.fields.map(({ name, type, pk, note }) => ({
        name,
        note,
        type: nameOf(type.schemaName, type.type_name),
        keys: [
          ...(pk || primary.some(({ value }) => value === name) ? ["PK"] : []),
          ...(foreign.some(({ from }) => from.columns.includes(name)) ? ["FK"] : []),
        ].join(" "),
      }));
      return { name, note: table.note, columns };
    }),
  );
  const groups = schemas
    .flatMap(({ tableGroups }) => tableGroups)
    .map(({ name, tables }) => ({
      name,
      tables: tables.map(({ schemaName, tableName }) => nameOf(schemaName, tableName)),
    }));
  return { tables, references, groups };
}

const quoted = (text: string) => `"${text.replace(/["\\]/g, "\\$&")}"`;
const html = (text: string) =>
  text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);

/** The tables for Graphviz: a row for each column, and each line from the row of one to the row of the other. */
export function graphOf({ tables, references, groups }: Shown): string {
  const cell = (text: string, attributes: string) => `<td ${attributes}>${html(text) || " "}</td>`;
  const port = (
    side: "left" | "right",
    { table, columns: [first] }: Shown["references"][0]["to"],
  ) => {
    const columns = tables.find(({ name }) => name === table)?.columns ?? [];
    return `${quoted(table)}:${side}${columns.findIndex(({ name }) => name === first)}`;
  };
  return [
    "digraph { rankdir=LR; ranksep=0.8; fontname=Helvetica",
    "node [shape=plain, fontname=Helvetica]; edge [dir=both]",
    ...tables.map(({ name, columns }) => {
      const head = `<tr><td colspan="3" bgcolor="lightgrey"><b>${html(name)}</b></td></tr>`;
      const rows = columns.map(({ name, type, keys }, i) =>
        [
          `<tr>${cell(name, `port="left${i}" align="left" sides="bl"`)}`,
          cell(type, 'align="left" sides="b"'),
          `${cell(keys, `port="right${i}" align="right" sides="br"`)}</tr>`,
        ].join(""),
      );
      return `${quoted(name)} [label=<<table border="0" cellborder="1" cellspacing="0" cellpadding="6">${head}${rows.join("")}</table>>]`;
    }),
    ...groups.map(
      ({ name, tables }, i) =>
        `subgraph cluster_${i} { label=${quoted(name)}; ${tables.map(quoted).join("; ")} }`,
    ),
    ...references.map(
      ({ from, to }) =>
        `${port("right", to)}:e -> ${port("left", from)}:w [arrowtail=${to.arrow}, arrowhead=${from.arrow}]`,
    ),
    "}",
  ].join("\n");
}

/** What the reader is told at a table of the drawing, in a line: its name, and the notes, which are not drawn. */
export function labelOf({ tables }: Shown, table: string): string {
  const { note, columns = [] } = tables.find(({ name }) => name === table) ?? {};
  const notes = columns.flatMap(({ name, note }) => (note?.trim() ? [noted(name, note)] : []));
  return [noted(table, note), ...notes].join("; ");
}

/** The tables for whoever does not see them: a title, then each table with its columns and each reference. */
export function inWords({ tables, references }: Shown): { title: string; text: string } {
  const title = `${count(tables.length, "table")} with ${count(references.length, "reference")}`;
  const text = described(title, [
    ...tables.flatMap(({ name, note, columns }) => [
      noted(name, note),
      ...columns.map(({ name, type, keys, note }) =>
        noted(`  ${name} ${type} ${keys}`.trimEnd(), note),
      ),
    ]),
    ...references.map(({ from, to }) => {
      const [here, there] = [from, to].map(
        ({ table, columns }) => `${table}(${columns.join(", ")})`,
      );
      return `${here} to ${there}: ${from.words} to ${to.words}`;
    }),
  ]);
  return { title, text };
}
