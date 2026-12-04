/**
 * sql.js, SQLite built to WebAssembly (sql-wasm.js and sql-wasm.wasm, the
 * package's own files), loaded in a worker. The script defines a global
 * `initSqlJs`; the module is handed to it as bytes, so it fetches nothing.
 *
 * `useOldExtensionFunctions: false` makes `sin()` and the other math functions
 * SQLite's own, not sql.js's older ones (which it warns about on first use).
 */
import type { InitOptions, SqlJsStatic } from "sql.js";

export type Sql = SqlJsStatic;

export async function load(): Promise<Sql> {
  importScripts("sql-wasm.js");
  const init = (globalThis as unknown as { initSqlJs: (o: InitOptions) => Promise<Sql> }).initSqlJs;
  const wasmBinary = await (await fetch("sql-wasm.wasm")).arrayBuffer();
  return init({ wasmBinary, useOldExtensionFunctions: false });
}
