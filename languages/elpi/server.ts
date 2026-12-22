/**
 * Elpi's language server, elpi-lsp, in this worker: its driver for a web worker
 * (webrunner/web_lsp_driver.ml), compiled by OCaml's WebAssembly or JavaScript backend.
 *
 * The driver takes the worker for its own: it sets `onmessage`, answers with `postMessage`, and
 * checks a document half a second after the last message. Here it has these names only while it
 * loads and while it handles a message, so that nothing of it runs at another time. A request
 * about a document checks it first, so no timer is needed.
 */
import { loadOcaml } from "../ocaml-script.ts";

export interface Message {
  id?: number;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { message: string };
}

type Handler = (event: { data: Message }) => void;

const scope = globalThis as unknown as {
  playground: { files: readonly string[] };
  postMessage: unknown;
  setTimeout: unknown;
  clearTimeout: unknown;
  console: Record<string, unknown>;
};

const WASM = "web_lsp_driver.bc.wasm.js";
const JS = "web_lsp_driver.bc.js";

/** Its code ended in the middle, as when the stack is full: what it knew is lost. */
export class Stopped extends Error {}

export class Server {
  #handler: Handler | undefined;
  #id = 0;

  /** Loads the server, or loads it anew; what it can do. */
  async start(): Promise<Record<string, unknown>> {
    this.#handler = undefined;
    const own = Object.getOwnPropertyDescriptor(scope, "onmessage");
    const set = new Promise<Handler>((resolve) => {
      Object.defineProperty(scope, "onmessage", {
        configurable: true,
        get: () => null,
        set: resolve,
      });
    });
    const { error } = scope.console;
    // It logs that it starts.
    scope.console["error"] = () => {};
    this.#handler = await loadOcaml(scope.playground.files.includes(WASM) ? WASM : JS, set);
    scope.console["error"] = error;
    if (own) Object.defineProperty(scope, "onmessage", own);
    else Reflect.deleteProperty(scope, "onmessage");
    const { result } = this.request("initialize", {
      processId: null,
      rootUri: null,
      capabilities: {},
    });
    this.notify("initialized", {});
    return (result as { capabilities: Record<string, unknown> }).capabilities;
  }

  /** What the server says in answer to a message. Throws `Stopped` if it ends in the middle. */
  #send(message: Message): Message[] {
    const said: Message[] = [];
    const { postMessage, setTimeout, clearTimeout } = scope;
    const { error, log, warn } = scope.console;
    scope.postMessage = (m: Message) => said.push(m);
    scope.setTimeout = () => 0;
    scope.clearTimeout = () => {};
    // Its log.
    Object.assign(scope.console, { error() {}, log() {}, warn() {} });
    try {
      (this.#handler as Handler)({ data: message });
    } catch (cause) {
      throw new Stopped("the language server stopped", { cause });
    } finally {
      Object.assign(scope, { postMessage, setTimeout, clearTimeout });
      Object.assign(scope.console, { error, log, warn });
    }
    return said;
  }

  notify(method: string, params: unknown): Message[] {
    return this.#send({ jsonrpc: "2.0", method, params } as Message);
  }

  /** The result of a request, and the notifications that came before it. */
  request(method: string, params: unknown): { result: unknown; notifications: Message[] } {
    const id = ++this.#id;
    const said = this.#send({ jsonrpc: "2.0", id, method, params } as Message);
    const answer = said.find((m) => m.id === id);
    // It logs what it could not do, and then may not answer.
    if (!answer || answer.error)
      throw new Stopped(answer?.error?.message ?? `no answer to ${method}`);
    return { result: answer.result, notifications: said.filter((m) => m.method !== undefined) };
  }
}
