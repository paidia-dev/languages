/**
 * Makes the site's own databases for the SQL package (docs/plan.md L62), each one file in SQLite's
 * format, which ATTACH opens (./databases.ts). Run by modules/languages/sql.nix:
 *
 *   node languages/sql/libraries.ts <given.json> <out-dir> <sql-wasm>
 *
 * A source is a script of SQL, which the package's own SQLite runs here, or a database file.
 */
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { runInThisContext } from "node:vm";
import { buildLibraries, type Given, readText, Refused } from "../libraries-build.ts";
import { locate } from "./analysis.ts";
import { Connection, load, type Sqlite } from "./engine.ts";
import { eachStatement, messageOf, refusal, significant } from "./script.ts";
import { lineStarts, rangeAt } from "./text.ts";

/** How a database file starts. */
const MAGIC = "SQLite format 3\0";

/** SQLite's own build, which is for a page's worker: it takes its files from the package. */
async function sqliteOf(directory: string): Promise<Sqlite> {
  const world = {
    importScripts: (path: string) => runInThisContext(readFileSync(join(directory, path), "utf8")),
    fetch: async (path: string) =>
      new Response(readFileSync(join(directory, path)), {
        headers: { "content-type": "application/wasm" },
      }),
  };
  Object.assign(globalThis, world);
  return load();
}

/** Runs a script; its first error stops the build, with its line. */
function runScript(db: Connection, name: string, file: string, text: string): void {
  const starts = lineStarts(text);
  eachStatement(db, text, ({ start, end, error, prepared }) => {
    const reason = refusal(significant(text, start, end));
    try {
      if (error) throw error;
      if (reason !== undefined) throw new Error(reason);
      while (prepared?.step()) {}
    } catch (thrown) {
      const problem = locate(text, start, end, error ?? messageOf(thrown));
      const { line } = rangeAt(starts, problem.start, problem.end).start;
      throw new Refused(name, `${file}:${line + 1}: ${problem.message}`);
    }
    return undefined;
  });
}

/** Opens a database file, which must be whole, and of modules that this SQLite has. */
function openFile(db: Connection, name: string, file: string, bytes: Uint8Array): void {
  // A write-ahead log is a second file: what the header says of it (bytes 18 and 19) goes.
  // A new array: SQLite takes no Buffer.
  const plain = Uint8Array.from(bytes);
  plain.fill(1, 18, 20);
  try {
    db.open(plain);
    const [[found]] = db.rows("pragma integrity_check") as [[string]];
    if (found !== "ok") throw new Error(found);
    db.exec("vacuum");
  } catch (thrown) {
    throw new Refused(name, `${file} does not open: ${messageOf(thrown)}`);
  }
}

function databaseOf(sqlite: Sqlite, { name, path = "" }: Given["sources"][number]): Uint8Array {
  // Nix puts a hash before the file's own name.
  const file = basename(path).replace(/^[0-9a-z]{32}-/, "");
  let bytes: Uint8Array;
  try {
    bytes = readFileSync(path);
  } catch {
    throw new Refused(name, `${file} is no file: give a script of SQL or a database`);
  }
  const db = new Connection(sqlite);
  try {
    if (new TextDecoder("latin1").decode(bytes.subarray(0, MAGIC.length)) === MAGIC)
      openFile(db, name, file, bytes);
    else runScript(db, name, file, readText(name, path));
    const tables = db.rows(
      "select name from sqlite_master where type in ('table', 'view') and name not like 'sqlite\\_%' escape '\\'",
    );
    if (tables.length === 0) throw new Refused(name, `${file} makes no table`);
    for (const [table] of tables)
      try {
        db.rows(`select * from "${String(table).replaceAll('"', '""')}" limit 1`);
      } catch (thrown) {
        throw new Refused(name, `${file}: ${String(table)}: ${messageOf(thrown)}`);
      }
    return db.export();
  } finally {
    db.close();
  }
}

await buildLibraries(async ({ sources }, [directory]) => {
  if (!directory) throw new Error("usage: libraries.ts <given.json> <out-dir> <sql-wasm>");
  const sqlite = await sqliteOf(directory);
  return sources.map((source) => ({
    name: source.name,
    modules: [source.name],
    files: { ".db": databaseOf(sqlite, source) },
  }));
});
