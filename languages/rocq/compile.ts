/**
 * Compiles Rocq files with the package's own coq-lsp (WebAssembly, ./worker.ts) under Node.js: a
 * `.vo` holds for one build of Rocq, and no other makes those that this one reads.
 *
 *   node languages/rocq/compile.ts <wasm-bin> <dir> <file.v>…
 *
 * `dir` is laid out as the worker's `/site` (./site.ts), with its `_CoqProject`; the files are
 * named from it, each after those it requires, and each `.vo` is written beside its file. An error
 * is `<file>:<line>:<column>: <message>` and exit status 1.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { runInThisContext } from "node:vm";
import { placeStdlib, SITE, type SiteFs, STDLIB } from "./site.ts";

const [bin, dir, ...files] = process.argv.slice(2);
if (!bin || !dir) throw new Error("usage: compile.ts <wasm-bin> <dir> <file.v>…");

type Json = Record<string, unknown>;
type Listener = (event: { data: unknown }) => void;
interface Diagnostic {
  severity?: number;
  message: string;
  range: { start: { line: number; character: number } };
}

const scope = globalThis as unknown as Json & {
  icoq?: { idle(): void; fs: SiteFs; core?: { callbacks?: { wacoq_post?: unknown } } };
};

// The world that coq-lsp's worker runs in: a browser's, by the names it asks for (./worker.ts).
class DedicatedWorkerGlobalScope {}
const listeners: Listener[] = [];
const waiting = new Map<number, (answer: Json) => void>();
const diagnostics = new Map<string, Diagnostic[]>();
Object.defineProperty(scope, "constructor", { value: DedicatedWorkerGlobalScope });
Object.assign(scope, {
  self: scope,
  // It says how it starts; what is printed here is only an error.
  console: { ...console, log: () => {} },
  DedicatedWorkerGlobalScope,
  fetch: async (input: unknown) => {
    const path = String(input).replace(/^\/*wasm-bin\/+/, "");
    const type = path.endsWith(".wasm") ? "application/wasm" : "application/octet-stream";
    return new Response(readFileSync(join(bin, path)), { headers: { "content-type": type } });
  },
  addEventListener: (type: string, listener: Listener) => {
    if (type === "message") listeners.push(listener);
  },
  removeEventListener: (_: string, listener: Listener) => {
    const at = listeners.indexOf(listener);
    if (at >= 0) listeners.splice(at, 1);
  },
  postMessage: (said: unknown) => {
    const message = (typeof said === "string" ? JSON.parse(said) : said) as Json;
    if (message["method"] === "textDocument/publishDiagnostics") {
      const params = message["params"] as { uri: string; diagnostics: Diagnostic[] };
      diagnostics.set(params.uri, params.diagnostics);
    } else if (message["method"] === undefined) waiting.get(message["id"] as number)?.(message);
  },
});
const send = (message: Json) => {
  const data = JSON.stringify({ jsonrpc: "2.0", ...message });
  for (const listener of [...listeners]) listener({ data });
};
/** What a file has first that is wrong. */
const errorIn = (uri: string) => diagnostics.get(uri)?.find((d) => (d.severity ?? 1) === 1);

/**
 * The server's answer; it works only while its `idle` is called. There is none about a file whose
 * check ended at an error (`max_errors`): `ended` says so.
 */
async function ask(method: string, params: Json, ended = () => false): Promise<Json> {
  const id = waiting.size + 1;
  let answer: Json | undefined;
  waiting.set(id, (a) => {
    answer = a;
  });
  send({ id, method, params });
  while (answer === undefined && !ended()) {
    scope.icoq?.idle();
    await new Promise((resolve) => setImmediate(resolve));
  }
  return answer ?? {};
}

runInThisContext(readFileSync(join(bin, "wacoq_worker.js"), "utf8"));
listeners.shift()?.({ data: "" });
while (!scope.icoq?.core?.callbacks?.wacoq_post)
  await new Promise((resolve) => setTimeout(resolve, 20));
const { fs } = scope.icoq;

placeStdlib(fs, readFileSync(join(bin, STDLIB)));
fs.mkdirSync(SITE, { recursive: true });
fs.writeFileSync(`${SITE}/_CoqProject`, readFileSync(join(dir, "_CoqProject")));
await ask("initialize", {
  processId: null,
  rootUri: `file://${SITE}`,
  workspaceFolders: [{ uri: `file://${SITE}`, name: "site" }],
  capabilities: {},
  initializationOptions: { eager_diagnostics: false, max_errors: 1 },
});
send({ method: "initialized", params: {} });

// Rocq begins a file with the warning settings of the sentence that it ran last, and with
// `Set Warnings "+all"` it cannot begin one (./adapter.ts). So it runs a sentence of a document that sets
// nothing before each.
const BLANK = "Check Set.";
const blank = `file://${SITE}/paidia_blank.v`;
send({
  method: "textDocument/didOpen",
  params: { textDocument: { uri: blank, languageId: "rocq", version: 1, text: BLANK } },
});

for (const file of files) {
  await ask("proof/goals", {
    textDocument: { uri: blank },
    position: { line: 0, character: BLANK.length },
    pp_format: "Str",
    command: BLANK,
  });
  const uri = `file://${SITE}/${file}`;
  const text = readFileSync(join(dir, file), "utf8");
  fs.mkdirSync(`${SITE}/${dirname(file)}`, { recursive: true });
  // The server saves beside the file, which has to be there.
  fs.writeFileSync(`${SITE}/${file}`, Buffer.from(text));
  const textDocument = { uri, languageId: "rocq", version: 1, text };
  send({ method: "textDocument/didOpen", params: { textDocument } });
  const document = { textDocument: { uri, version: 1 } };
  const checked = await ask("coq/getDocument", document, () => errorIn(uri) !== undefined);
  const wrong = errorIn(uri);
  const saved = wrong ? undefined : await ask("coq/saveVo", document);
  const failure = (checked["error"] ?? saved?.["error"]) as { message: string } | undefined;
  if (wrong || failure) {
    const { line, character } = wrong?.range.start ?? { line: 0, character: 0 };
    const message = wrong?.message ?? failure?.message;
    process.stdout.write(`${file}:${line + 1}:${character + 1}: ${message}\n`);
    process.exit(1);
  }
  const vo = `${file}o`;
  mkdirSync(dirname(join(dir, vo)), { recursive: true });
  writeFileSync(join(dir, vo), fs.readFileSync(`${SITE}/${vo}`));
  send({ method: "textDocument/didClose", params: { textDocument: { uri } } });
}
process.exit(0);
