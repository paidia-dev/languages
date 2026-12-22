/**
 * What the language server computes of packages, done when the package is built, by running the
 * server itself, as the worker does, on programs that import them: its cache of the standard
 * library (modules/languages/go.nix),
 *
 *   node languages/go/cache.ts <out-dir> <gopls.wasm> <wasm_exec.js>
 *
 * and of the modules a site adds (./libraries.ts). The command reads `library.json` and
 * `sources.pack` in `out-dir` (./pack.ts) and writes `cache.pack`. What is in the cache is found by
 * the hash of what it was computed from: with other sources or another server nothing is found, and
 * the server computes it again.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
// The global one is the server's while it runs.
import process from "node:process";
import { runInThisContext } from "node:vm";
import { Files } from "./files.ts";
import type { ListedPackage } from "./go-command.ts";
import { pack, unpack } from "../pack.ts";
import { isPublic, type LibraryIndex } from "./library.ts";
import { CACHE, install, startServer } from "./server.ts";

const ROOT = "file:///play";
/** The program ends in a finding of an analyzer, which therefore comes when they are done. */
const FINDING = "unreachable code";
const program = (imports: readonly string[]) =>
  [
    "package main",
    'import "fmt"',
    ...imports.filter((path) => path !== "fmt").map((path) => `import _ "${path}"`),
    "func main() {",
    "\treturn",
    "\tfmt.Println()",
    "}",
    "",
  ].join("\n");

/** A promise, and what settles it. */
function pending() {
  let resolve = () => {};
  let reject = (_: Error) => {};
  const promise = new Promise<void>((done, failed) => {
    resolve = done;
    reject = failed;
  });
  return { promise, resolve, reject };
}

/**
 * Runs the server on `files` and gives, for each list of packages, the files it adds to its cache
 * for them. It goes on running: the caller ends the process.
 */
export async function computed(
  files: Files,
  { gopls, glue, version }: { gopls: string; glue: string; version: string },
  lists: readonly (readonly string[])[],
  added: readonly ListedPackage[] = [],
): Promise<(readonly [path: string, bytes: Uint8Array])[][]> {
  runInThisContext(readFileSync(glue, "utf8"), { filename: glue });
  const server = startServer(await WebAssembly.compile(readFileSync(gopls)), files, version, added);
  const send = (message: object) => server.post(JSON.stringify({ jsonrpc: "2.0", ...message }));
  const uriOf = (n: number) => `${ROOT}/all${n}/main.go`;

  /** Of each program, when the server is done with it, and what it says is wrong there. */
  const waiting = lists.map(() => pending());
  const ready = pending();
  server.ended.then((why) => {
    for (const { reject } of [ready, ...waiting]) reject(new Error(why));
  });
  server.listen((received) => {
    const { id, method, params } = JSON.parse(received);
    if (method === undefined) ready.resolve();
    else if (id !== undefined)
      send({ id, result: method === "workspace/configuration" ? [null] : null });
    else if (method === "textDocument/publishDiagnostics") {
      const one = waiting.find((_, n) => uriOf(n) === params.uri);
      const found = params.diagnostics as { severity: number; message: string }[];
      const error = found.find((d) => d.severity === 1);
      if (error) one?.reject(new Error(error.message));
      else if (found.some((d) => d.message === FINDING)) one?.resolve();
    }
  });
  send({
    id: 1,
    method: "initialize",
    params: { rootUri: ROOT, workspaceFolders: [{ uri: ROOT, name: "play" }], capabilities: {} },
  });
  await ready.promise;
  send({ method: "initialized", params: {} });

  const known = new Set(files.list(CACHE));
  const caches = [];
  for (const [n, imports] of lists.entries()) {
    const document = { uri: uriOf(n), languageId: "go", version: 1, text: program(imports) };
    send({ method: "textDocument/didOpen", params: { textDocument: document } });
    await waiting[n]?.promise;
    const cached = files.list(CACHE).filter((path) => !known.has(path));
    caches.push(
      cached.map((path) => {
        known.add(path);
        const bytes = files.read(`${CACHE}/${path}`);
        if (bytes === undefined) throw new Error(`no file ${path}`);
        return [path, bytes] as const;
      }),
    );
  }
  return caches;
}

if (import.meta.main) {
  const [out, gopls, glue] = process.argv.slice(2);
  if (!out || !gopls || !glue)
    throw new Error("usage: cache.ts <out-dir> <gopls.wasm> <wasm_exec.js>");
  const index = JSON.parse(readFileSync(join(out, "library.json"), "utf8")) as LibraryIndex;
  const files = new Files();
  install(files, unpack(readFileSync(join(out, "sources.pack"))));
  const all = Object.keys(index.packages).filter(isPublic);
  const [cached = []] = await computed(files, { gopls, glue, version: index.version }, [all]);
  writeFileSync(join(out, "cache.pack"), pack(cached));
  console.log(`cache: ${cached.length} files`);
  process.exit(0);
}
