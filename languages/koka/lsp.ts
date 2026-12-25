/**
 * The language-server worker of the Koka package: Koka's own language server
 * (koka-lsp.wasm, `koka-lsp-wasm` built as a reactor, the framework's docs/plan.md D7) behind
 * the host's JSON-RPC messages. A classic worker (a module worker made from a
 * blob: URL does not start in Chromium inside the frame's opaque origin): it
 * loads and starts the server in the background, and the messages that arrive
 * meanwhile wait for its listener (the framework's docs/protocol.md §3.1).
 *
 * The server is a WebAssembly reactor and never blocks. `start` initialises
 * it; `handleMessage` feeds it one message and returns; its replies leave
 * through `globalThis.kokaPost`. GHC's scheduler runs its threads between
 * those calls and on timers, so no SharedArrayBuffer is needed. The module's
 * `ghc_wasm_jsffi` imports come from the glue (jsffi.js) that GHC's
 * post-link step wrote for it.
 *
 * It reads the same standard library as the compiler (stdlib.json) from an
 * in-memory file system, and keeps the documents the host opens in its own
 * memory. Documents are `playground:///…` for the host and `file:///…` for
 * the server, which only knows files.
 */
import { ConsoleStdout, File, OpenFile, PreopenDirectory, WASI } from "@bjorn3/browser_wasi_shim";
import { type Bundle, FLAGS, filesOf, tree } from "./engine.ts";
import { SEARCH_PATH } from "./messages.ts";

const scope = globalThis as unknown as {
  setImmediate?: (callback: () => void) => void;
  kokaPost?: (message: string) => void;
  kokaJsffi(exports: Record<string, unknown>): WebAssembly.ModuleImports;
  importScripts(...urls: string[]): void;
  postMessage(message: string): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
};

// The glue calls `setImmediate`, which workers lack: a message to ourselves
// runs the callback after the current task, without a timer's clamping.
if (scope.setImmediate === undefined) {
  const queue: (() => void)[] = [];
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    for (const callback of queue.splice(0)) callback();
  };
  scope.setImmediate = (callback) => {
    queue.push(callback);
    channel.port2.postMessage(0);
  };
}

/** The diagnostics each once, for the server repeats some, and without the package's directories. */
function shown(diagnostics: { message: string }[]): unknown[] {
  const each = new Set(
    diagnostics.map((d) => JSON.stringify({ ...d, message: d.message.replace(SEARCH_PATH, "") })),
  );
  return [...each].map((d) => JSON.parse(d));
}

/** Rewrite every string of a JSON value that starts with `from`, to start with `to`. */
function rewrite(value: unknown, from: string, to: string): unknown {
  if (typeof value === "string")
    return value.startsWith(from) ? to + value.slice(from.length) : value;
  if (Array.isArray(value)) return value.map((v) => rewrite(v, from, to));
  if (typeof value === "object" && value !== null)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewrite(v, from, to)]));
  return value;
}

const HOST = "playground:///";
const SERVER = "file:///";

async function main(): Promise<void> {
  const [module, bundle] = await Promise.all([
    WebAssembly.compileStreaming(fetch("koka-lsp.wasm")),
    fetch("stdlib.json").then((r) => r.json() as Promise<Bundle>),
  ]);
  // The glue defines `globalThis.kokaJsffi`.
  scope.importScripts("jsffi.js");

  const wasi = new WASI(
    ["koka-lsp", "--language-server", "--lsstdio", ...FLAGS, "-v0"],
    [],
    [
      new OpenFile(new File([])),
      ConsoleStdout.lineBuffered(() => {}),
      ConsoleStdout.lineBuffered(() => {}),
      new PreopenDirectory("/", tree(filesOf(bundle))),
    ],
    { debug: false },
  );
  const exports: Record<string, unknown> = {};
  const instance = await WebAssembly.instantiate(module, {
    ghc_wasm_jsffi: scope.kokaJsffi(exports),
    wasi_snapshot_preview1: wasi.wasiImport as WebAssembly.ModuleImports,
  });
  Object.assign(exports, instance.exports);
  wasi.initialize(instance);

  // The first document the server checks loads the standard library's interfaces, which takes
  // longer than the host's session waits for a document's diagnostics (D85). So the worker holds
  // the answer to `initialize` back, opens a document of its own, waits for the server's
  // diagnostics on it, and only then answers: the host's first document finds the server warm.
  // The host never sees the warm-up's messages.
  const warm = "file:///warm-up.kk";
  let initializeId: unknown;
  let warming: { answered(reply: Record<string, unknown>): void; published(): void } | undefined;
  scope.kokaPost = (message) => {
    const parsed = JSON.parse(message) as Record<string, unknown>;
    if (warming && parsed["id"] === initializeId && ("result" in parsed || "error" in parsed)) {
      warming.answered(parsed);
      return;
    }
    if (parsed["method"] === "textDocument/publishDiagnostics") {
      const params = parsed["params"] as { uri: string; diagnostics: { message: string }[] };
      if (warming && params.uri === warm) {
        warming.published();
        return;
      }
      parsed["params"] = { ...params, diagnostics: shown(params.diagnostics) };
    }
    scope.postMessage(JSON.stringify(rewrite(parsed, SERVER, HOST)));
  };
  const { start, handleMessage } = instance.exports as unknown as {
    start(): Promise<void>;
    handleMessage(message: string): Promise<void>;
  };
  await start();

  const send = (message: Record<string, unknown>) =>
    handleMessage(JSON.stringify(message)).catch((error: unknown) => {
      console.error(error);
    });

  /**
   * Answers `initialize` with the server's own reply, once the server has published diagnostics
   * for a document of its own (waiting at most 10 s for those, so that the host's own limit on
   * the request holds). `initialized` and the document follow the reply, as LSP has it.
   */
  const initialize = async (message: Record<string, unknown>) => {
    initializeId = message["id"];
    let answered!: (reply: Record<string, unknown>) => void;
    let published!: () => void;
    const answer = new Promise<Record<string, unknown>>((resolve) => {
      answered = resolve;
    });
    const diagnosed = new Promise<void>((resolve) => {
      published = resolve;
    });
    warming = { answered, published };
    await send(message);
    const reply = await answer;
    if ("error" in reply) {
      warming = undefined;
      scope.postMessage(JSON.stringify(rewrite(reply, SERVER, HOST)));
      return;
    }
    await send({ jsonrpc: "2.0", method: "initialized", params: {} });
    await send({
      jsonrpc: "2.0",
      method: "textDocument/didOpen",
      params: {
        textDocument: {
          uri: warm,
          languageId: "koka",
          version: 1,
          text: "fun warm() : int\n  1 + 1\n",
        },
      },
    });
    await Promise.race([diagnosed, new Promise((resolve) => setTimeout(resolve, 10_000))]);
    await send({
      jsonrpc: "2.0",
      method: "textDocument/didClose",
      params: { textDocument: { uri: warm } },
    });
    warming = undefined;
    scope.postMessage(JSON.stringify(rewrite(reply, SERVER, HOST)));
  };

  scope.addEventListener("message", (event) => {
    if (typeof event.data !== "string") return;
    const message = rewrite(JSON.parse(event.data), HOST, SERVER) as Record<string, unknown>;
    if (message["method"] === "initialize") void initialize(message);
    // `initialized` went to the server during the warm-up.
    else if (message["method"] !== "initialized") void send(message);
  });
}

void main();
