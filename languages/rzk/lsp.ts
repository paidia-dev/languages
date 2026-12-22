/**
 * The language-server worker of the Rzk package: Rzk's own language server (haskell/Main.hs,
 * `start` and `handleMessage`), behind the host's messages. It answers hover, completion,
 * definitions, references, symbols, semantic tokens and formatting, and its checker's diagnostics.
 *
 * What stands between them:
 *
 * - The server checks one project, the files that `rzk.yaml` lists, all in one scope. The documents
 *   of a page are programs of their own, so each gets a server of its own, with its text as
 *   `/main.rzk` of a file system in memory.
 * - The server reads the project from files, and again when it is told that they changed. A change
 *   goes to the open document at once, and to the file when the typing pauses.
 * - It knows no names while the text does not parse, which is most of the time while one types, so
 *   completion then offers the names it knew last. Rzk's commands and words are offered with them.
 */
import { File } from "@bjorn3/browser_wasi_shim";
import { instantiate, loadRzk, reason } from "./engine.ts";
import { MAIN, message as readable, syntaxError } from "./messages.ts";
import { completions } from "./words.ts";

type Message = Record<string, unknown> & { id?: unknown; method?: string };
type Obj = Record<string, unknown>;

const scope = globalThis as unknown as {
  playground: { starting(promise: PromiseLike<unknown>): void };
  postMessage(message: string): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
};

/** The document's URI for the server. */
const FILE = `file:///${MAIN}`;
/** The id of the request for the names, which is not the host's. */
const NAMES = "names";
/** How long the text must rest before it is checked, in milliseconds. */
const PAUSE = 200;

const encoder = new TextEncoder();
const send = (message: Message) =>
  scope.postMessage(JSON.stringify({ jsonrpc: "2.0", ...message }));

/** `value` with every string that is `from` replaced by `to`. */
function replaced(value: unknown, from: string, to: string): unknown {
  if (value === from) return to;
  if (Array.isArray(value)) return value.map((v) => replaced(v, from, to));
  if (typeof value === "object" && value !== null)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, replaced(v, from, to)]));
  return value;
}

/** One running server and what it may read. */
interface Server {
  file: File;
  /** What it says; set by its document. */
  heard: (message: Message) => void;
  /** Told when it stopped by an error. */
  failed: (why: string) => void;
  tell(message: Message): void;
  stop(): void;
}

async function startServer(module: WebAssembly.Module): Promise<Server> {
  const file = new File([]);
  const root = new Map([
    [MAIN, file],
    ["rzk.yaml", new File(encoder.encode(`include:\n  - ${MAIN}\n`))],
  ]);
  const server: Server = {
    file,
    heard: () => {},
    failed: () => {},
    tell: () => {},
    stop: () => {},
  };
  const { exports, stop } = await instantiate(
    module,
    root,
    () => {},
    (why) => server.failed(why),
    (message) => server.heard(JSON.parse(message) as Message),
  );
  server.stop = stop;
  server.tell = (message) => {
    exports
      .handleMessage(JSON.stringify({ jsonrpc: "2.0", ...message }))
      .catch((error: unknown) => server.failed(reason(error)));
  };
  await exports.start();
  return server;
}

/** Starts a server and does LSP's handshake with it; `initialized`, which begins a check, waits. */
async function initialized(module: WebAssembly.Module, capabilities: Obj) {
  const server = await startServer(module);
  const result = await new Promise<Obj>((resolve, reject) => {
    server.heard = (message) => {
      if (message.id !== "initialize") return;
      if (message["result"]) resolve(message["result"] as Obj);
      else reject(new Error(JSON.stringify(message["error"])));
    };
    server.failed = (why) => reject(new Error(why));
    server.tell({
      id: "initialize",
      method: "initialize",
      // Of the client only what it shows of a document: the server then asks it for nothing.
      params: { processId: null, rootUri: "file:///", capabilities },
    });
  });
  return { server, result };
}

/** An open document with its server. The messages that come while that starts wait. */
class Document {
  readonly #uri: string;
  readonly #start: () => Promise<Server>;
  #text: string;
  #version: number;
  /** The version in the file, which the server checks. */
  #checked = 0;
  #server: Promise<Server> | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** The requests without an answer, and which of them ask for completion. */
  readonly #waiting = new Map<unknown, string>();
  #names: Obj[] = [];
  #closed = false;

  constructor(uri: string, version: number, text: string, start: () => Promise<Server>) {
    this.#uri = uri;
    this.#version = version;
    this.#text = text;
    this.#start = start;
    this.#open();
  }

  #open() {
    this.#server = this.#start().then((server) => {
      server.heard = (message) => this.#heard(message);
      server.failed = (why) => this.#failed(server, why);
      if (this.#closed) server.stop();
      else {
        this.#write(server);
        server.tell({
          method: "textDocument/didOpen",
          params: {
            textDocument: {
              uri: FILE,
              languageId: "rzk",
              version: this.#version,
              text: this.#text,
            },
          },
        });
        server.tell({ method: "initialized", params: {} });
      }
      return server;
    });
    this.#server.catch((error: unknown) => this.#failed(undefined, reason(error)));
  }

  #write(server: Server) {
    server.file.data = encoder.encode(this.#text);
    this.#checked = this.#version;
  }

  #tell(message: Message) {
    void this.#server?.then(
      (server) => server.tell(message),
      () => {},
    );
  }

  change(version: number, text: string) {
    this.#version = version;
    this.#text = text;
    if (this.#server === undefined) return this.#open();
    this.#tell({
      method: "textDocument/didChange",
      params: { textDocument: { uri: FILE, version }, contentChanges: [{ text }] },
    });
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      void this.#server?.then(
        (server) => {
          this.#write(server);
          server.tell({
            method: "workspace/didChangeWatchedFiles",
            params: { changes: [{ uri: FILE, type: 2 }] },
          });
        },
        () => {},
      );
    }, PAUSE);
  }

  request(message: Message) {
    if (this.#server === undefined) return send({ id: message.id, result: null });
    this.#waiting.set(message.id, message.method ?? "");
    this.#tell(replaced(message, this.#uri, FILE) as Message);
  }

  cancel(message: Message) {
    this.#tell(message);
  }

  close() {
    this.#closed = true;
    clearTimeout(this.#timer);
    void this.#server?.then(
      (server) => server.stop(),
      () => {},
    );
  }

  #publish(diagnostics: unknown) {
    send({
      method: "textDocument/publishDiagnostics",
      params: { uri: this.#uri, version: this.#checked, diagnostics },
    });
  }

  #heard(message: Message) {
    if (this.#closed) return;
    if (message.method === "textDocument/publishDiagnostics") {
      const { diagnostics } = message["params"] as {
        diagnostics: { code?: string; message: string }[];
      };
      // Which names the check found, for completion while the text does not parse.
      this.#tell({
        id: NAMES,
        method: "textDocument/completion",
        params: { textDocument: { uri: FILE }, position: { line: 0, character: 0 } },
      });
      this.#publish(
        diagnostics.map((d) =>
          // The server marks some of these elsewhere than its message says.
          d.code === "parse-error"
            ? syntaxError(this.#text.split("\n"), d.message)
            : { ...d, message: readable(d.message) },
        ),
      );
      return;
    }
    if (message.id === NAMES) return this.#known(message);
    // Its log and its progress are for an editor's own panels.
    if (message.method !== undefined || !this.#waiting.has(message.id)) return;
    const method = this.#waiting.get(message.id);
    this.#waiting.delete(message.id);
    const answer = replaced(message, FILE, this.#uri) as Message;
    if (method === "textDocument/completion") {
      this.#known(message);
      return send({ id: message.id, result: completions(this.#names, this.#text) });
    }
    if (method === "textDocument/hover" && answer["result"]) {
      // The server says first in which file the name is defined.
      const { contents } = answer["result"] as { contents: { value: string } };
      contents.value = contents.value.replace(`/${MAIN}\n\n`, "");
    }
    send(answer);
  }

  /** Keeps the definitions that the server knows; none if the text does not parse. */
  #known(message: Message) {
    const items = (message["result"] ?? []) as (Obj & { documentation?: { value: string } })[];
    for (const { documentation } of items)
      if (documentation) documentation.value = documentation.value.replace(` in *${MAIN}*`, "");
    if (items.length > 0) this.#names = items;
  }

  /** The server stopped, by a full memory say: the next change starts another. */
  #failed(server: Server | undefined, why: string) {
    server?.stop();
    this.#server = undefined;
    clearTimeout(this.#timer);
    for (const id of this.#waiting.keys()) send({ id, result: null });
    this.#waiting.clear();
    if (this.#closed) return;
    const at = { line: 0, character: 0 };
    this.#publish([
      {
        range: { start: at, end: at },
        severity: 1,
        source: "rzk",
        message: `Rzk stopped: ${why}.`,
      },
    ]);
  }
}

function serve(module: WebAssembly.Module) {
  const documents = new Map<string, Document>();
  let capabilities: Obj = {};
  /** The server that answered the host's `initialize`, for the first document. */
  let spare: Server | undefined;

  const start = async () => {
    const ready = spare;
    spare = undefined;
    return ready ?? (await initialized(module, capabilities)).server;
  };

  const handle = async (message: Message) => {
    const params = (message["params"] ?? {}) as Obj & {
      textDocument?: { uri: string; version: number; text: string };
    };
    const uri = params.textDocument?.uri ?? "";
    switch (message.method) {
      case "initialize": {
        const client = (params["capabilities"] ?? {}) as Obj;
        capabilities = client["textDocument"] ? { textDocument: client["textDocument"] } : {};
        const { server, result } = await initialized(module, capabilities);
        spare = server;
        return send({ id: message.id, result });
      }
      case "textDocument/didOpen": {
        const { version = 0, text = "" } = params.textDocument ?? {};
        documents.get(uri)?.close();
        documents.set(uri, new Document(uri, version, text, start));
        return;
      }
      case "textDocument/didChange": {
        const changes = params["contentChanges"] as { text: string }[];
        const last = changes.at(-1);
        if (last) documents.get(uri)?.change(params.textDocument?.version ?? 0, last.text);
        return;
      }
      case "textDocument/didClose":
        documents.get(uri)?.close();
        documents.delete(uri);
        return;
      case "$/cancelRequest":
        for (const document of documents.values()) document.cancel(message);
        return;
    }
    if (message.id === undefined || message.method === undefined) return;
    const document = documents.get(uri);
    if (document) document.request(message);
    else if (message.method === "shutdown") send({ id: message.id, result: null });
    else send({ id: message.id, error: { code: -32601, message: `no ${message.method}` } });
  };

  scope.addEventListener("message", ({ data }) => {
    if (typeof data !== "string") return;
    const message = JSON.parse(data) as Message;
    handle(message).catch((error: unknown) => {
      if (message.id !== undefined)
        send({ id: message.id, error: { code: -32603, message: reason(error) } });
    });
  });
}

scope.playground.starting(loadRzk().then(serve));
