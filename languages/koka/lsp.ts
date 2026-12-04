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

async function loadModule(path: string): Promise<WebAssembly.Module> {
  try {
    return await WebAssembly.compileStreaming(fetch(path));
  } catch {
    // Served with another type than application/wasm: compile the bytes.
    return WebAssembly.compile(await (await fetch(path)).arrayBuffer());
  }
}

async function main(): Promise<void> {
  const [module, bundle] = await Promise.all([
    loadModule("koka-lsp.wasm"),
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

  scope.kokaPost = (message) => {
    scope.postMessage(JSON.stringify(rewrite(JSON.parse(message), SERVER, HOST)));
  };
  const { start, handleMessage } = instance.exports as unknown as {
    start(): Promise<void>;
    handleMessage(message: string): Promise<void>;
  };
  await start();

  scope.addEventListener("message", (event) => {
    if (typeof event.data !== "string") return;
    handleMessage(JSON.stringify(rewrite(JSON.parse(event.data), HOST, SERVER))).catch(
      (error: unknown) => {
        console.error(error);
      },
    );
  });
}

void main();
