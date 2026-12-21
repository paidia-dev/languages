/**
 * Fills the language server's cache of the standard library when the package is built
 * (modules/languages/go.nix), by running the server itself, as the worker does, on a program that
 * imports every package:
 *
 *   node languages/go/cache.ts <out-dir> <gopls.wasm> <wasm_exec.js>
 *
 * Reads `library.json` and `sources.pack` in `out-dir` (./pack.ts) and writes `cache.pack`. What is
 * in the cache is found by the hash of what it was computed from: with other sources or another
 * server nothing is found, and the server computes it again.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
// The global one is the server's while it runs.
import process from "node:process";
import { runInThisContext } from "node:vm";
import { Files } from "./files.ts";
import { isPublic, type LibraryIndex, pack, unpack } from "./library.ts";
import { CACHE, install, startServer } from "./server.ts";

const [out, gopls, glue] = process.argv.slice(2);
if (!out || !gopls || !glue)
  throw new Error("usage: cache.ts <out-dir> <gopls.wasm> <wasm_exec.js>");

const index = JSON.parse(readFileSync(join(out, "library.json"), "utf8")) as LibraryIndex;
const files = new Files();
install(files, unpack(readFileSync(join(out, "sources.pack"))));
runInThisContext(readFileSync(glue, "utf8"), { filename: glue });
const module = await WebAssembly.compile(readFileSync(gopls));
const server = startServer(module, files, index.version);
server.ended.then((why) => {
  throw new Error(why);
});

const ROOT = "file:///play";
const uri = `${ROOT}/all/main.go`;
const imports = Object.keys(index.packages).filter(isPublic);
const send = (message: object) => server.post(JSON.stringify({ jsonrpc: "2.0", ...message }));
/** The program ends in a finding of an analyzer, which therefore comes when they are done. */
const FINDING = "unreachable code";
const text = [
  "package main",
  'import "fmt"',
  ...imports.filter((path) => path !== "fmt").map((path) => `import _ "${path}"`),
  "func main() {",
  "\treturn",
  "\tfmt.Println()",
  "}",
  "",
].join("\n");

await new Promise<void>((resolve, reject) => {
  server.listen((received) => {
    const { id, method, params } = JSON.parse(received);
    if (method === undefined) {
      send({ method: "initialized", params: {} });
      const document = { uri, languageId: "go", version: 1, text };
      send({ method: "textDocument/didOpen", params: { textDocument: document } });
    } else if (id !== undefined)
      send({ id, result: method === "workspace/configuration" ? [null] : null });
    else if (method === "textDocument/publishDiagnostics" && params.uri === uri) {
      const found = params.diagnostics as { severity: number; message: string }[];
      const error = found.find((d) => d.severity === 1);
      if (error) reject(new Error(error.message));
      else if (found.some((d) => d.message === FINDING)) resolve();
    }
  });
  send({
    id: 1,
    method: "initialize",
    params: { rootUri: ROOT, workspaceFolders: [{ uri: ROOT, name: "play" }], capabilities: {} },
  });
});

const cached = files.list(CACHE).map((path) => {
  const bytes = files.read(`${CACHE}/${path}`);
  if (bytes === undefined) throw new Error(`no file ${path}`);
  return [path, bytes] as const;
});
writeFileSync(join(out, "cache.pack"), pack(cached));
console.log(`cache: ${cached.length} files`);
process.exit(0);
