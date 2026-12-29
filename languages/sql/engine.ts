/**
 * SQLite's own WebAssembly build (`sqlite3.js` and `sqlite3.wasm`, made from
 * SQLite's source by its `ext/wasm` build: modules/languages/sql.nix), and
 * the part of its C API the workers use. A classic worker loads the
 * "vanilla" build with `importScripts`, which defines `sqlite3InitModule`.
 * In unit tests, the same SQLite comes from the npm distribution
 * (`@sqlite.org/sqlite-wasm`), whose types these are.
 *
 * Statements are prepared through the C API (`sqlite3_prepare_v3`), not the
 * object API's `prepare`, because only the C API says where a statement ends
 * (its tail) and where an error is (`sqlite3_error_offset`).
 */
import type { Database, Sqlite3Static } from "@sqlite.org/sqlite-wasm";

export type Sqlite = Sqlite3Static;

/** A column's value as `sqlite3_column_js` gives it: a blob is a Uint8Array. */
export type Value = string | number | bigint | Uint8Array | null;

interface InitOptions {
  locateFile?(path: string, prefix: string): string;
}

export async function load(): Promise<Sqlite> {
  importScripts("sqlite3.js");
  const init = (globalThis as unknown as { sqlite3InitModule(o?: InitOptions): Promise<Sqlite> })
    .sqlite3InitModule;
  // The worker runs from a blob: URL, so sqlite3.js cannot find sqlite3.wasm
  // beside itself; the frame's world serves the package's files by name.
  return init({ locateFile: (path) => path });
}

/** SQLite's own message, and where in the text it points (an index), if it says. */
export class SqliteError extends Error {
  readonly at: number | undefined;
  constructor(message: string, at?: number) {
    super(message);
    this.at = at;
  }
}

/** UTF-8 offsets of a text's UTF-16 indexes, as TextEncoder encodes it. */
function utf8Offsets(text: string): Uint32Array {
  const at = new Uint32Array(text.length + 1);
  let b = 0;
  for (let i = 0; i < text.length; i++) {
    at[i] = b;
    const c = text.charCodeAt(i);
    if (c < 0x80) b += 1;
    else if (c < 0x800) b += 2;
    else if (c < 0xdc00 && c >= 0xd800 && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      at[++i] = b;
      b += 4;
    } else b += 3;
  }
  at[text.length] = b;
  return at;
}

/** The first index whose UTF-8 offset is `byte` or more. */
function indexAt(offsets: Uint32Array, byte: number): number {
  let lo = 0;
  let hi = offsets.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((offsets[mid] ?? 0) < byte) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** A prepared statement, finalised by its owner. */
export class Statement {
  readonly #sqlite: Sqlite;
  readonly #db: Database;
  readonly pointer: number;

  constructor(sqlite: Sqlite, db: Database, pointer: number) {
    this.#sqlite = sqlite;
    this.#db = db;
    this.pointer = pointer;
  }

  columnNames(): string[] {
    const { capi } = this.#sqlite;
    const n = capi.sqlite3_column_count(this.pointer);
    return Array.from({ length: n }, (_, i) => capi.sqlite3_column_name(this.pointer, i));
  }

  /** Whether it is an `EXPLAIN QUERY PLAN`. */
  get asksForPlan(): boolean {
    return this.#sqlite.capi.sqlite3_stmt_isexplain(this.pointer) === 2;
  }

  /** Runs one step; true while it has a row. */
  step(): boolean {
    const { capi } = this.#sqlite;
    const rc = capi.sqlite3_step(this.pointer);
    if (rc === capi.SQLITE_ROW) return true;
    if (rc === capi.SQLITE_DONE) return false;
    throw new SqliteError(capi.sqlite3_errmsg(this.#db));
  }

  /** The current row: an integer is a number, or a bigint beyond 2^53. */
  row(): Value[] {
    const { capi } = this.#sqlite;
    const n = capi.sqlite3_column_count(this.pointer);
    return Array.from(
      { length: n },
      (_, i) => (capi.sqlite3_column_js(this.pointer, i) ?? null) as Value,
    );
  }

  /** A REAL of the current row as SQLite writes it, `3.0`; undefined for any other value. */
  real(column: number): string | undefined {
    const { capi } = this.#sqlite;
    return capi.sqlite3_column_type(this.pointer, column) === capi.SQLITE_FLOAT
      ? (capi.sqlite3_column_text(this.pointer, column) ?? undefined)
      : undefined;
  }

  finalize(): void {
    this.#sqlite.capi.sqlite3_finalize(this.pointer);
  }
}

/** Where `prepare` found the next statement, or SQLite's error for it. */
export type Prepared =
  | { statement: Statement | undefined; tail: number }
  | { error: SqliteError; tail?: undefined };

/** A fresh in-memory database. */
export class Connection {
  readonly #sqlite: Sqlite;
  readonly db: Database;

  constructor(sqlite: Sqlite) {
    this.#sqlite = sqlite;
    this.db = new sqlite.oo1.DB(":memory:");
  }

  close(): void {
    this.db.close();
  }

  /** Runs every statement of `sql` to its end; SQLite's message if one fails. */
  exec(sql: string): void {
    const { capi } = this.#sqlite;
    if (capi.sqlite3_exec(this.db, sql, 0, 0, 0) !== capi.SQLITE_OK)
      throw new SqliteError(capi.sqlite3_errmsg(this.db));
  }

  /** Attaches a copy of the database `bytes`, in memory, by the name that `as` gives it: `AS shop`. */
  attach(bytes: Uint8Array, as: string): void {
    this.exec(`ATTACH ':memory:' ${as}`);
    const [newest] = this.rows("select name from pragma_database_list order by seq desc limit 1");
    this.open(bytes, String(newest?.[0]));
  }

  /** Puts a copy of the database `bytes`, in memory, in the place of `database`. */
  open(bytes: Uint8Array, database = "main"): void {
    const { capi, wasm } = this.#sqlite;
    // Made with sqlite3_malloc: SQLite frees it, and lets it grow.
    const copy = wasm.allocFromTypedArray(bytes);
    const flags = capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_RESIZEABLE;
    const { length } = bytes;
    const rc = capi.sqlite3_deserialize(this.db, database, copy, length, length, flags);
    if (rc !== capi.SQLITE_OK) throw new SqliteError(capi.sqlite3_errmsg(this.db));
  }

  /** The database as the bytes of a file. */
  export(): Uint8Array {
    return this.#sqlite.capi.sqlite3_js_db_export(this.db);
  }

  /** The rows of one query. */
  rows(sql: string): Value[][] {
    const rows: Value[][] = [];
    this.prepareEach(sql, 0, (p) => {
      if ("error" in p) throw p.error;
      if (!p.statement) return false;
      try {
        while (p.statement.step()) rows.push(p.statement.row());
      } finally {
        p.statement.finalize();
      }
      return false;
    });
    return rows;
  }

  /** Rows the latest INSERT, UPDATE or DELETE changed (sqlite3_changes64). */
  changes(): number {
    return Number(this.#sqlite.capi.sqlite3_changes64(this.db));
  }

  /**
   * Prepares statements of `text` one at a time from index `from`: `next`
   * gets each (indexes into `text`) and answers where to go on from, or
   * false to stop. The text is copied into the module's memory once.
   */
  prepareEach(text: string, from: number, next: (prepared: Prepared) => number | false): void {
    const { capi, wasm } = this.#sqlite;
    const offsets = utf8Offsets(text);
    const size = offsets[text.length] ?? 0;
    const scope = wasm.scopedAllocPush();
    try {
      const [ppStmt, pzTail] = wasm.scopedAllocPtr(2);
      const sql = wasm.scopedAlloc(size + 1);
      new TextEncoder().encodeInto(text, wasm.heap8u().subarray(sql, sql + size));
      wasm.poke8(sql + size, 0);
      if (ppStmt === undefined || pzTail === undefined) throw new Error("no memory");
      let pos: number | false = from;
      while (pos !== false && pos < text.length) {
        const head = offsets[pos] ?? 0;
        wasm.pokePtr(ppStmt, 0);
        wasm.pokePtr(pzTail, 0);
        const rc = capi.sqlite3_prepare_v3(this.db, sql + head, size - head, 0, ppStmt, pzTail);
        if (rc !== capi.SQLITE_OK) {
          const offset = capi.sqlite3_error_offset(this.db);
          const at = offset >= 0 ? indexAt(offsets, head + offset) : undefined;
          pos = next({ error: new SqliteError(capi.sqlite3_errmsg(this.db), at) });
        } else {
          const pointer = wasm.peekPtr(ppStmt);
          const tail = indexAt(offsets, wasm.peekPtr(pzTail) - sql);
          const statement = pointer ? new Statement(this.#sqlite, this.db, pointer) : undefined;
          pos = next({ statement, tail });
        }
      }
    } finally {
      wasm.scopedAllocPop(scope);
    }
  }
}
