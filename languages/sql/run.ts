/**
 * The run worker of the SQL package: serves the outputs. `run` executes the
 * whole script in a fresh in-memory SQLite database, statement by
 * statement, and streams what each statement gives: a table for one that
 * returns rows, a tree for an EXPLAIN QUERY PLAN (plan.ts), a line for the
 * rows an INSERT, UPDATE or DELETE of the reader's code changed. It stops at the first error
 * (status `error`, SQLite's message, linked to the statement). `schema` shows
 * the tables and their columns the script creates, each linked to its CREATE
 * statement; it runs only the schema statements, and answers status `error`
 * with the problems when a statement is rejected, so that a host keeps the
 * last good schema while the script is half typed (schema.ts).
 *
 * A statement that never ends is the host's timeout, which restarts the
 * worker (the framework's docs/protocol.md §4.4). Every run opens a new database, and a copy of
 * each of the site's own that it attaches (databases.ts), so runs share nothing.
 */
import type { Item, Range } from "@paidia/protocol";
import { serve, type Server } from "@paidia/worker";
import { analyze, locate } from "./analysis.ts";
import { attach, type Databases, loadDatabases, refused } from "./databases.ts";
import { Connection, load, type Sqlite, type Value } from "./engine.ts";
import { planOf } from "./plan.ts";
import { eachStatement, isDml, messageOf, significant } from "./script.ts";
import { schemaOutput } from "./schema.ts";
import { rangeAt } from "./text.ts";

/** Rows shown for one statement; the rest are left out, and the output says so. */
const MAX_ROWS = 1000;

/** Characters shown of one text value; a longer one ends in `…`. */
const MAX_CELL = 2000;

const TABLE = "application/vnd.playground.table+json";

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

const hex = (bytes: Uint8Array) =>
  `x'${[...bytes.slice(0, 32)].map((b) => b.toString(16).padStart(2, "0")).join("")}${bytes.length > 32 ? "…" : ""}'`;

/**
 * A value as the table shows it: a blob as hex, an integer beyond 2^53 (a
 * bigint) exactly, as its digits, a very long text cut. A REAL is what SQLite
 * writes (`real`), as text where a number would be shown otherwise: `3.0`, `Inf`.
 */
function cell(value: Value, real: string | undefined): string | number | null {
  if (value instanceof Uint8Array) return hex(value);
  if (typeof value === "bigint") return String(value);
  if (real !== undefined) return real === String(value) ? Number(value) : real;
  return typeof value === "string" && value.length > MAX_CELL
    ? `${value.slice(0, MAX_CELL)}…`
    : value;
}

const text = (stream: "stdout" | "stderr", line: string, source: Range): Item => ({
  kind: "text/x-ansi",
  data: { stream, text: `${line}\n` },
  source,
});

function start(sqlite: Sqlite, databases: Databases): Server {
  return {
    name: "sqlite",
    produce: {
      run: ({ document, emit }) => {
        const source = document.text;
        const db = new Connection(sqlite);
        let status: "ok" | "error" = "ok";
        let printed = false;
        const print = (items: Item[]) => {
          printed = true;
          emit(items);
        };
        try {
          eachStatement(db, source, (s) => {
            const range = rangeAt(source, s.start, s.end);
            if (s.error !== undefined || !s.prepared) {
              const problem = locate(source, s.start, s.end, s.error ?? "");
              status = "error";
              print([
                text(
                  "stderr",
                  `error: ${problem.message}`,
                  rangeAt(source, problem.start, problem.end),
                ),
              ]);
              return false;
            }
            const statement = s.prepared;
            try {
              const tokens = significant(source, s.start, s.end);
              const reason = refused(tokens, databases);
              if (reason !== undefined) {
                status = "error";
                print([text("stderr", `error: ${reason}`, range)]);
                return false;
              }
              if (attach(db, source, tokens, databases)) return undefined;
              if (statement.asksForPlan) {
                print([planOf(statement, range)]);
                return undefined;
              }
              const columns = statement.columnNames();
              const dml = isDml(tokens);
              if (columns.length > 0) {
                const rows: (string | number | null)[][] = [];
                let more = false;
                while (statement.step()) {
                  if (rows.length === MAX_ROWS) {
                    more = true;
                    break;
                  }
                  rows.push(statement.row().map((value, i) => cell(value, statement.real(i))));
                }
                const caption = dml
                  ? `${plural(db.changes(), "row")} changed`
                  : more
                    ? `the first ${plural(rows.length, "row")}; there are more`
                    : plural(rows.length, "row");
                print([
                  { kind: TABLE, data: { columns, rows, null: "NULL" }, source: range },
                  text("stdout", caption, range),
                ]);
              } else {
                statement.step();
                // What the page's hidden code fills in is not the reader's result.
                if (dml && s.start >= document.codeStart)
                  print([text("stdout", `${plural(db.changes(), "row")} changed`, range)]);
              }
            } catch (thrown) {
              status = "error";
              print([text("stderr", `error: ${messageOf(thrown)}`, range)]);
              return false;
            }
            return undefined;
          });
        } finally {
          db.close();
        }
        if (!printed) print([text("stdout", "ok", rangeAt(source, 0, source.length))]);
        return status;
      },
      schema: ({ document }) => schemaOutput(analyze(sqlite, document.text, databases)),
    },
  };
}

serve(Promise.all([load(), loadDatabases()]).then((loaded) => start(...loaded)));
