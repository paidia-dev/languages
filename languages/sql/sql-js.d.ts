/**
 * The part of sql.js (SQLite built to WebAssembly) that the workers call. The
 * package ships no types of its own. `sql-wasm.js` is loaded as a script in a
 * worker (`engine.ts`) and imported as a module in unit tests.
 */
declare module "sql.js" {
  export type Value = number | string | Uint8Array | null;

  export interface Statement {
    /** Runs the statement one step; true while it has a row. */
    step(): boolean;
    /** The current row. */
    get(): Value[];
    getColumnNames(): string[];
    /** The statement's own SQL text. */
    getSQL(): string;
    free(): boolean;
  }

  /** Prepares the first statement of a text, and says where the rest starts. */
  export interface StatementIterator {
    next(): { done: boolean; value: Statement };
    getRemainingSQL(): string;
    /** Frees the iterator and the statement it last returned. */
    return(): unknown;
  }

  export interface QueryExecResult {
    columns: string[];
    values: Value[][];
  }

  export interface Database {
    exec(sql: string): QueryExecResult[];
    run(sql: string): Database;
    iterateStatements(sql: string): StatementIterator;
    /** Rows the latest INSERT, UPDATE or DELETE changed (sqlite3_changes). */
    getRowsModified(): number;
    close(): void;
  }

  export interface SqlJsStatic {
    Database: new () => Database;
  }

  export interface InitOptions {
    wasmBinary?: ArrayBuffer | Uint8Array;
    /** false: SQLite's own math functions, not sql.js's older extension functions. */
    useOldExtensionFunctions?: boolean;
  }

  export default function initSqlJs(options?: InitOptions): Promise<SqlJsStatic>;
}
