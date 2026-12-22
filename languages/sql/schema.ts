/**
 * The `schema` output: the tables, views, indexes and triggers a script creates
 * as a tree, each linked to its statement, and a tree for each database it attaches. A script with a problem (a statement
 * SQLite rejects) has no schema to show: the answer is status `error` with the
 * problems as diagnostics, never a tree of what came before them (the framework's docs/protocol.md
 * §5.2), so a host that keeps the last good result while the reader types keeps it.
 */
import type { Item } from "@paidia/protocol";
import type { Analysis, Entry } from "./analysis.ts";
import { lineStarts, rangeAt } from "./text.ts";

const TREE = "application/vnd.playground.tree+json";
const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

function treeOf(database: string, entries: Entry[], starts: number[]) {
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
      range: rangeAt(starts, e.start, e.end),
      children: e.columns.map((c) => ({
        label: columnLabel(c),
        kind: "column",
        range: rangeAt(starts, e.start, e.end),
      })),
    })),
  };
}

export function schemaOutput(analysis: Analysis): { status: "ok" | "error"; items: Item[] } {
  const starts = lineStarts(analysis.text);
  if (analysis.problems.length > 0)
    return {
      status: "error",
      items: [
        {
          kind: DIAGNOSTICS,
          data: analysis.problems.map((p) => ({
            range: rangeAt(starts, p.start, p.end),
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
    items: [...databases].map((database) => ({
      kind: TREE,
      data: treeOf(
        database,
        entries.filter((e) => own(e) === database),
        starts,
      ),
    })),
  };
}
