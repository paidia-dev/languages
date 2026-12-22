/**
 * The Rocq package's worker: coq-lsp's WebAssembly worker (`wacoq_worker.js`,
 * the OCaml bytecode of the server run by ocamlrun in WebAssembly, the framework's docs/plan.md
 * D29) behind the host's JSON-RPC messages. A classic script that loads the
 * vendored worker with `importScripts` and drives it from here; the messages themselves are the
 * adapter's (adapter.ts).
 *
 * What the vendored worker expects, and how this one gives it:
 * - Its first message is the base URI of its files. We pass an empty one and
 *   map every path it fetches to one of the package's files.
 * - It posts objects, and takes JSON strings or arrays. Its `postMessage` and
 *   `addEventListener` are ours while it loads; it never sees the real ones.
 * - It checks documents only when `icoq.idle()` runs, every 200 ms. A document
 *   of fifty sentences would take ten seconds, so we also call it in a loop
 *   while work is pending.
 * - Interrupts need SharedArrayBuffer, which the frame lacks (the vendored
 *   worker falls back to ArrayBuffer and never sees one set up). A check cannot
 *   be interrupted: the host's timeout restarts the worker (the framework's docs/protocol.md 4.4).
 *
 * It serves `lsp` and `outputs` both: Rocq's state is in this one worker, and a
 * second would load the library again.
 */
import { adapt } from "./adapter.ts";
import { OUTPUTS } from "./outputs.ts";

type Listener = (event: { data: unknown }) => void;

const scope = globalThis as unknown as {
  fetch: (input: unknown, init?: unknown) => Promise<Response>;
  importScripts(...urls: string[]): void;
  postMessage(message: unknown): void;
  addEventListener(type: string, listener: unknown, options?: unknown): void;
  removeEventListener(type: string, listener: unknown, options?: unknown): void;
  playground: { starting(promise: PromiseLike<unknown>): void };
  icoq?: { idle(): void; core?: { callbacks?: { wacoq_post?: unknown } } };
};

const post = scope.postMessage.bind(scope);
const nativeAdd = scope.addEventListener.bind(scope);

// Paths the vendored worker fetches: "/wasm-bin//x" for the package's "wasm-bin/x".
const nativeFetch = scope.fetch.bind(scope);
scope.fetch = (input) => {
  const raw = input instanceof URL ? input.href : String(input);
  return nativeFetch(raw.replace(/\/{2,}/g, "/").replace(/^\//, ""));
};

// The vendored worker decides whether it runs in a browser by the name of its
// global's constructor and by `DedicatedWorkerGlobalScope`. In a browser worker
// both hold; the conformance kit's Node worker thread is no such scope.
if (scope.constructor?.name !== "DedicatedWorkerGlobalScope") {
  class DedicatedWorkerGlobalScope {}
  Object.defineProperty(scope, "constructor", { value: DedicatedWorkerGlobalScope });
  Object.defineProperty(scope, "DedicatedWorkerGlobalScope", { value: DedicatedWorkerGlobalScope });
}

// --- Loading the vendored worker -------------------------------------------

const vendored: Listener[] = [];
scope.addEventListener = (type, listener, options) => {
  if (type === "message") vendored.push(listener as Listener);
  else nativeAdd(type, listener, options);
};
scope.removeEventListener = (type, listener) => {
  if (type !== "message") return;
  const at = vendored.indexOf(listener as Listener);
  if (at >= 0) vendored.splice(at, 1);
};
let fromServer: (message: unknown) => void = () => {};
scope.postMessage = (message) => {
  pump();
  fromServer(message);
};
scope.importScripts("wasm-bin/wacoq_worker.js");
// Its first listener reads the base URI.
const first = vendored.shift();
if (!first) throw new Error("the Rocq worker did not listen");
first({ data: "" });

const adapter = adapt({
  host: {
    post,
    listen: (handler) =>
      nativeAdd("message", (event: { data: unknown }) => {
        if (typeof event.data === "string") handler(event.data);
      }),
  },
  server: {
    post: (message) => {
      for (const listener of [...vendored]) listener({ data: message });
      pump();
    },
    listen: (handler) => {
      fromServer = handler;
    },
  },
  root: "file:///",
  outputs: OUTPUTS,
});

// The server is ready when it has registered its callbacks.
scope.playground.starting(
  new Promise<void>((resolve) => {
    const poll = () => (scope.icoq?.core?.callbacks?.wacoq_post ? resolve() : setTimeout(poll, 20));
    poll();
  }),
);

// --- Driving the checker ---------------------------------------------------

let busyUntil = 0;
let pumping = false;
const channel = new MessageChannel();
channel.port1.onmessage = () => {
  pumping = false;
  if (scope.icoq && (Date.now() < busyUntil || !adapter.idle())) {
    try {
      scope.icoq.idle();
    } catch (error) {
      console.error(error);
    }
    wake();
  }
};
function wake(): void {
  if (pumping) return;
  pumping = true;
  channel.port2.postMessage(0);
}
/** Keep calling the server's `idle` until it has been quiet for a while. */
function pump(): void {
  busyUntil = Date.now() + 300;
  wake();
}
