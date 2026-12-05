/**
 * The Rocq package's worker: coq-lsp's WebAssembly worker (`wacoq_worker.js`,
 * the OCaml bytecode of the server run by ocamlrun in WebAssembly, the framework's docs/plan.md
 * D29) behind the host's JSON-RPC messages. A classic script that loads the
 * vendored worker with `importScripts` and drives it from here.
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
 *
 * Documents are `playground:///…` for the host and `file:///…` for coq-lsp.
 * `goals` asks coq-lsp for `proof/goals` at the cursor. `run` checks the whole
 * document and answers with the messages of its commands.
 */
import { ErrorCodes, METHODS, PROTOCOL_VERSION } from "@code-playgrounds/protocol";
import { OUTPUTS } from "./outputs.ts";
import { type Diagnostic, renderGoals, renderRun } from "./render.ts";

type Json = Record<string, unknown>;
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

const HOST = "playground:///";
const SERVER = "file:///";
const post = scope.postMessage.bind(scope);
const nativeAdd = scope.addEventListener.bind(scope);

// Paths the vendored worker fetches: "/wasm-bin//x" for the package's "wasm-bin/x".
const nativeFetch = scope.fetch.bind(scope);
scope.fetch = (input) => {
  const raw = input instanceof URL ? input.href : String(input);
  return nativeFetch(raw.replace(/\/{2,}/g, "/").replace(/^\//, ""));
};

/** Rewrite every string of a JSON value with `change`. */
function rewrite(value: unknown, change: (s: string) => string): unknown {
  if (typeof value === "string") return change(value);
  if (Array.isArray(value)) return value.map((v) => rewrite(v, change));
  if (typeof value === "object" && value !== null)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewrite(v, change)]));
  return value;
}

// A document is `playground:///<id>/<name>.v` for the host. coq-lsp takes the file's
// name for the module's, which must be an identifier (a document that is not one
// never checks): `file:///<identifier>.v` for the server, one per host document.
const toServerUri = new Map<string, string>();
const toHostUri = new Map<string, string>();
function serverUri(uri: string): string {
  let known = toServerUri.get(uri);
  if (known === undefined) {
    const name = uri.slice(uri.lastIndexOf("/") + 1).replace(/\.[^.]*$/, "");
    let module = name.replace(/[^A-Za-z0-9_]/g, "_");
    if (!/^[A-Za-z]/.test(module)) module = `M${module}`;
    for (let n = 2; toHostUri.has(`${SERVER}${module}.v`); n++) module = `${module}_${n}`;
    known = `${SERVER}${module}.v`;
    toServerUri.set(uri, known);
    toHostUri.set(known, uri);
  }
  return known;
}
const uriToServer = (s: string) => (s.startsWith(HOST) ? serverUri(s) : s);
const uriToHost = (s: string) => (s.startsWith(SERVER) ? (toHostUri.get(s) ?? s) : s);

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
scope.postMessage = (message) => fromServer(message);
scope.importScripts("wasm-bin/wacoq_worker.js");
// Its first listener reads the base URI.
const first = vendored.shift();
if (!first) throw new Error("the Rocq worker did not listen");
first({ data: "" });

const toServer = (message: Json) => {
  const text = JSON.stringify(rewrite(message, uriToServer));
  for (const listener of [...vendored]) listener({ data: text });
  pump();
};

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
  if (scope.icoq && (Date.now() < busyUntil || !idle)) {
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

// --- State -----------------------------------------------------------------

interface Open {
  uri: string;
  version: number;
  text: string;
}
const documents = new Map<string, Open>();
/** The latest diagnostics coq-lsp published for each document, with their version. */
const diagnostics = new Map<string, { version: number; list: Json[] }>();
/** Whether the server has nothing left to check (`$/coq/serverStatus`). */
let idle = true;
const waiting: (() => void)[] = [];

// Requests we made of the server (negative ids, so the host's never clash), by id; and host requests we are running.
const mine = new Map<number, (reply: Json) => void>();
const running = new Map<number | string, Running>();
let counter = 0;
let initializeId: number | string | undefined;

const send = (message: Json) => post(JSON.stringify({ jsonrpc: "2.0", ...message }));

function ask(method: string, params: unknown): { id: number; reply: Promise<Json> } {
  const id = -++counter;
  const reply = new Promise<Json>((resolve) => mine.set(id, resolve));
  toServer({ jsonrpc: "2.0", id, method, params });
  return { id, reply };
}

function fromServer(raw: unknown): void {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return;
  const message = rewrite(raw, uriToHost) as Json;
  if (message["jsonrpc"] !== "2.0") return;
  pump();
  const id = message["id"];
  const method = message["method"];
  if (typeof method !== "string") {
    // A response.
    if (typeof id === "number" && mine.has(id)) {
      mine.get(id)?.(message);
      mine.delete(id);
      return;
    }
    if (id === initializeId && message["result"]) {
      const result = message["result"] as { capabilities?: Json };
      result.capabilities = {
        ...result.capabilities,
        experimental: { playground: { version: PROTOCOL_VERSION, outputs: OUTPUTS } },
      };
    }
    post(JSON.stringify(message));
    return;
  }
  const params = message["params"] as Json | undefined;
  if (method === "textDocument/publishDiagnostics" && params) {
    const uri = params["uri"] as string;
    const version = (params["version"] as number | undefined) ?? 0;
    diagnostics.set(uri, { version, list: (params["diagnostics"] as Json[]) ?? [] });
    notify();
  } else if (method === "$/coq/serverStatus" && params) {
    idle = params["status"] === "Idle";
    notify();
  }
  // A request from the server (`window/workDoneProgress/create` …): not answered by the host.
  if (id !== undefined) {
    toServer({ jsonrpc: "2.0", id, result: null });
    return;
  }
  post(JSON.stringify(message));
}

function notify(): void {
  for (const wake of waiting.splice(0)) wake();
}

/** Resolves once `ready()` holds, re-checking at every message from the server. */
function until(ready: () => boolean, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const check = () => {
      if (signal.aborted) reject(new Cancelled());
      else if (ready()) resolve();
      else waiting.push(check);
    };
    signal.addEventListener("abort", check, { once: true });
    check();
  });
}

class Cancelled extends Error {}

// --- The host's messages ---------------------------------------------------

const OPTIONS = {
  eager_diagnostics: true,
  show_coq_info_messages: true,
  show_notices_as_diagnostics: true,
  goal_after_tactic: true,
  messages_follow_goal: false,
  max_errors: 150,
  pp_type: 0,
};

nativeAdd("message", (event: { data: unknown }) => {
  if (typeof event.data !== "string") return;
  let message: Json;
  try {
    message = JSON.parse(event.data) as Json;
  } catch {
    return;
  }
  const method = message["method"];
  const id = message["id"] as number | string | undefined;
  const params = message["params"] as Json | undefined;
  if (typeof method !== "string") {
    // A response to a request the server made: we answered it ourselves.
    return;
  }
  switch (method) {
    case "initialize": {
      initializeId = id;
      const init = (params ?? {}) as Json;
      toServer({
        ...message,
        params: {
          ...init,
          initializationOptions: { ...OPTIONS, ...(init["initializationOptions"] as Json) },
        },
      });
      return;
    }
    case "textDocument/didOpen": {
      const td = (params as { textDocument: Open }).textDocument;
      documents.set(td.uri, { uri: td.uri, version: td.version, text: td.text });
      break;
    }
    case "textDocument/didChange": {
      const p = params as {
        textDocument: { uri: string; version: number };
        contentChanges: { text: string }[];
      };
      const text = p.contentChanges.at(-1)?.text;
      if (text !== undefined)
        documents.set(p.textDocument.uri, {
          uri: p.textDocument.uri,
          version: p.textDocument.version,
          text,
        });
      break;
    }
    case "textDocument/didClose": {
      const uri = (params as { textDocument: { uri: string } }).textDocument.uri;
      documents.delete(uri);
      diagnostics.delete(uri);
      break;
    }
    case "$/cancelRequest": {
      const target = running.get((params as { id: number | string }).id);
      if (target) {
        target.abort();
        return;
      }
      break;
    }
    case "textDocument/hover":
    case "textDocument/completion":
    case "textDocument/definition":
      void afterChecking(message);
      return;
    case METHODS.produce:
    case METHODS.action:
    case METHODS.reset:
    case METHODS.release:
      void playground(method, id, params ?? {});
      return;
    case "exit":
      return;
  }
  toServer(message);
});

interface Running {
  abort(): void;
  serverId?: number;
}

/** Registers host request `id` as running; cancelling it also cancels the request it made of the server. */
function track(id: number | string): { controller: AbortController; entry: Running } {
  const controller = new AbortController();
  const entry: Running = {
    abort: () => {
      controller.abort();
      if (entry.serverId !== undefined)
        toServer({ jsonrpc: "2.0", method: "$/cancelRequest", params: { id: entry.serverId } });
    },
  };
  running.set(id, entry);
  return { controller, entry };
}

/**
 * Forwards a request about a position once the server has checked up to it.
 * coq-lsp answers such a request at once or not at all ("Document is not
 * ready"), since an editor asks after the check; a host may ask at once.
 * Asking for the goals first makes the server check up to the position.
 */
async function afterChecking(message: Json): Promise<void> {
  const id = message["id"] as number | string;
  const params = message["params"] as {
    textDocument: { uri: string };
    position: { line: number; character: number };
  };
  const doc = documents.get(params.textDocument.uri);
  if (!doc) {
    toServer(message);
    return;
  }
  const { controller, entry } = track(id);
  try {
    const request = ask("proof/goals", {
      textDocument: { uri: doc.uri, version: doc.version },
      position: params.position,
      pp_format: "Str",
    });
    entry.serverId = request.id;
    await reply(request, controller.signal);
    running.delete(id);
    toServer(message);
  } catch {
    running.delete(id);
    send({ id, error: { code: ErrorCodes.RequestCancelled, message: "cancelled" } });
  }
}

// --- playground/* ----------------------------------------------------------

async function playground(method: string, id: number | string | undefined, params: Json) {
  if (method === METHODS.release) return;
  if (id === undefined) return;
  if (method === METHODS.reset) {
    send({ id, result: null });
    return;
  }
  const { controller, entry } = track(id);
  try {
    if (method !== METHODS.produce) throw new Rpc(ErrorCodes.MethodNotFound, `unknown ${method}`);
    const uri = (params["textDocument"] as { uri: string }).uri;
    const doc = documents.get(uri);
    if (!doc) throw new Rpc(ErrorCodes.InvalidParams, `no open document ${uri}`);
    const output = params["output"];
    let result: { status: "ok" | "error"; items: unknown[] };
    if (output === "goals") {
      const range = params["range"] as { start: { line: number; character: number } } | undefined;
      const position = range?.start ?? { line: 0, character: 0 };
      const request = ask("proof/goals", {
        textDocument: { uri: doc.uri, version: doc.version },
        position,
        pp_format: "Str",
        compact: false,
      });
      entry.serverId = request.id;
      result = renderGoals(await reply(request, controller.signal));
    } else if (output === "run") {
      result = await check(
        doc,
        (params["context"] as { text: string; role: string }[] | undefined) ?? [],
        entry,
        controller.signal,
      );
    } else throw new Rpc(ErrorCodes.InvalidParams, `no output ${String(output)}`);
    send({ id, result });
  } catch (error) {
    if (controller.signal.aborted || error instanceof Cancelled)
      send({ id, error: { code: ErrorCodes.RequestCancelled, message: "cancelled" } });
    else if (error instanceof Rpc)
      send({ id, error: { code: error.code, message: error.message } });
    else
      send({
        id,
        error: {
          code: ErrorCodes.InternalError,
          message: error instanceof Error ? error.message : String(error),
        },
      });
  } finally {
    running.delete(id);
  }
}

class Rpc extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

/** The answer to a request of ours, unless the host cancels first. */
function reply(request: { reply: Promise<Json> }, signal: AbortSignal): Promise<Json> {
  return new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(new Cancelled()), { once: true });
    void request.reply.then(resolve);
  });
}

let runs = 0;

/**
 * Checks the whole document and gives what its commands printed. With hidden
 * files (`context`) the server checks a copy of prelude, setup, the document
 * and tests in one, and the results are mapped back to the document's lines.
 */
async function check(
  doc: Open,
  context: { text: string; role: string }[],
  entry: Running,
  signal: AbortSignal,
): Promise<{ status: "ok" | "error"; items: unknown[] }> {
  const before = context.filter((c) => c.role !== "tests").map((c) => c.text);
  const after = context.filter((c) => c.role === "tests").map((c) => c.text);
  let target = doc;
  let offset = 0;
  if (before.length > 0 || after.length > 0) {
    const head = before.length > 0 ? `${before.join("\n")}\n` : "";
    offset = head === "" ? 0 : head.split("\n").length - 1;
    const directory = doc.uri.slice(0, doc.uri.lastIndexOf("/") + 1);
    target = {
      uri: `${directory}run${++runs}.v`,
      version: 1,
      text: head + doc.text + (after.length > 0 ? `\n${after.join("\n")}` : ""),
    };
    toServer({
      jsonrpc: "2.0",
      method: "textDocument/didOpen",
      params: {
        textDocument: { uri: target.uri, languageId: "rocq", version: 1, text: target.text },
      },
    });
  }
  try {
    const lines = target.text.split("\n");
    // Goals at the end make the server check everything before it.
    const request = ask("proof/goals", {
      textDocument: { uri: target.uri, version: target.version },
      position: { line: lines.length - 1, character: (lines.at(-1) ?? "").length },
      pp_format: "Str",
    });
    entry.serverId = request.id;
    await reply(request, signal);
    delete entry.serverId;
    const done = () => {
      const published = diagnostics.get(target.uri);
      return published !== undefined && published.version >= target.version && idle;
    };
    // A document with nothing to say may publish nothing: give the last ones a moment.
    await Promise.race([
      until(done, signal),
      new Promise<void>((resolve) => setTimeout(resolve, 1000)),
    ]);
    if (signal.aborted) throw new Cancelled();
    const published = diagnostics.get(target.uri);
    const list = published && published.version >= target.version ? published.list : [];
    return renderRun(list as unknown as Diagnostic[], offset, doc.text.split("\n").length);
  } finally {
    if (target !== doc) {
      toServer({
        jsonrpc: "2.0",
        method: "textDocument/didClose",
        params: { textDocument: { uri: target.uri } },
      });
      diagnostics.delete(target.uri);
    }
  }
}
