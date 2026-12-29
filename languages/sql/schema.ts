/**
 * The `schema` output: the tables, views, indexes and triggers a script creates as a tree, each linked to
 * its statement, and a tree for each database it attaches. Where foreign keys join the tables, a diagram of
 * them stands above it. A script with a problem (a statement SQLite rejects) has no schema to show: the answer
 * is status `error` with the problems as diagnostics, never a tree of what came before them (the framework's
 * docs/protocol.md §5.2), so a host that keeps the last good result while the reader types keeps it.
 */
import type { Item } from "@paidia/protocol";
import type { Analysis, Column, Entry } from "./analysis.ts";
import { rangeAt } from "./text.ts";

const GRAPH = "application/vnd.playground.graph+json";
const TREE = "application/vnd.playground.tree+json";
const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

/** Tables of one diagram, and columns of one of its tables: more are not taken in at a glance. */
const MAX_TABLES = 40;
const MAX_COLUMNS = 24;

/** The tables with their columns, and an edge from each foreign key to the table that it names. */
function diagramOf(entries: Entry[], text: string): Item[] {
  const tables = entries.filter(({ kind }) => kind === "table");
  const idOf = ({ database, name }: Entry) => `${database}.${name}`;
  const edges = tables.flatMap((from) =>
    from.references.flatMap(({ columns, table }) => {
      const name = table.toLowerCase();
      const to = tables.find((t) => t.database === from.database && t.name.toLowerCase() === name);
      return to ? [{ from: idOf(from), to: idOf(to), label: columns.join(", ") }] : [];
    }),
  );
  if (edges.length === 0 || tables.length > MAX_TABLES) return [];
  const nodes = tables.map((table) => ({
    id: idOf(table),
    label: [table.name, ...columnLines(table.columns)].join("\n"),
    kind: "table",
    range: rangeAt(text, table.start, table.end),
  }));
  return [{ kind: GRAPH, data: { layout: "layered", nodes, edges } }];
}

/** A line for each column: the names, the types and the primary key, each below the one before. */
function columnLines(columns: Column[]): string[] {
  const shown = columns.slice(0, MAX_COLUMNS);
  const [names, types] = [shown.map(({ name }) => name), shown.map(({ type }) => type)].map(
    (texts) => {
      const most = Math.max(0, ...texts.map(({ length }) => length));
      return texts.map((one) => one.padEnd(most));
    },
  );
  const lines = shown.map(({ primaryKey }, i) =>
    `  ${names?.[i]}  ${types?.[i]}${primaryKey > 0 ? "  PK" : ""}`.trimEnd(),
  );
  const rest = columns.length - shown.length;
  return rest > 0 ? [...lines, `  … and ${rest} more`] : lines;
}

function treeOf(database: string, entries: Entry[], text: string) {
  const label = (e: Entry) => {
    if (e.kind === "index") return `index ${e.name} on ${e.table}`;
    if (e.kind === "trigger") return `trigger ${e.name} on ${e.table}`;
    return e.name;
  };
  const columnLabel = (c: Entry["columns"][number]) =>
    [
      c.name,
      c.type,
      c.primaryKey > 0 ? "PRIMARY KEY" : "",
      c.notNull ? "NOT NULL" : "",
      c.default !== null ? `DEFAULT ${c.default}` : "",
    ]
      .filter(Boolean)
      .join(" ");
  return {
    label: entries.length ? database : `${database} (no tables yet)`,
    kind: "database",
    children: entries.map((e) => ({
      label: label(e),
      kind: e.kind,
      range: rangeAt(text, e.start, e.end),
      children: e.columns.map((c) => ({
        label: columnLabel(c),
        kind: "column",
        range: rangeAt(text, e.start, e.end),
      })),
    })),
  };
}

export function schemaOutput(analysis: Analysis): { status: "ok" | "error"; items: Item[] } {
  if (analysis.problems.length > 0)
    return {
      status: "error",
      items: [
        {
          kind: DIAGNOSTICS,
          data: analysis.problems.map((p) => ({
            range: rangeAt(analysis.text, p.start, p.end),
            severity: 1,
            source: "sqlite",
            message: p.message,
          })),
        },
      ],
    };
  const entries = [...analysis.schema.values()];
  // What is temporary shows with the script's own.
  const own = (e: Entry) => (e.database === "temp" ? "main" : e.database);
  const databases = entries.length > 0 ? new Set(entries.map(own)) : ["main"];
  return {
    status: "ok",
    items: [...databases].flatMap((database): Item[] => {
      const some = entries.filter((e) => own(e) === database);
      const tree = treeOf(database, some, analysis.text);
      return [...diagramOf(some, analysis.text), { kind: TREE, data: tree }];
    }),
  };
}
