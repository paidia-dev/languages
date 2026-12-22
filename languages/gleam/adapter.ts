/**
 * Between the host and Gleam's own language server (compiler/src/server.rs, in WebAssembly):
 * LSP passes through, and the worker adds only what a playground's host needs.
 *
 * - **Documents.** Each document is a project of its own, as each playground is: the host's
 *   `playground:///<path>.gleam` is `file:///<path>/src/main.gleam` for the server, the module
 *   `main` that a run compiles too. LSP's URI fields are rewritten both ways; a place outside
 *   the documents (the standard library's source) reaches the host as
 *   `playground://outside/`, as the framework's bridges do (its D99).
 * - **The steps.** The server takes one message at a time and answers within the call. As in
 *   `gleam lsp`, a request is answered at once, after the changed documents are compiled, and
 *   the documents are compiled when the client has sent nothing for 100 ms (`PAUSE_MS`), which
 *   publishes their diagnostics. A request the server lacks gets JSON-RPC's MethodNotFound
 *   from the worker and compiles nothing.
 * - **Diagnostics.** The server publishes a document's diagnostics when they change, without
 *   a version. Since it compiled the text it was last given, the worker adds that version, and
 *   publishes none for a changed document that compiled clean and so got no publication: the
 *   host then knows the diagnostics of each version.
 * - **The handshake.** The worker answers `initialize` with the server's capabilities, and
 *   `shutdown` and `exit` itself; `initialized` is the server's already.
 * - **What the server says to itself** (progress, its own requests, messages to show) stays in
 *   the worker. A diagnostic of a document that is not open is dropped.
 */
import type { Endpoint } from "@paidia/worker";

const HOST = "playground:///";
const SERVER = "file:///";
const OUTSIDE = "playground://outside/";
const MODULE = "/src/main.gleam";
/** How long the client is quiet before the documents are compiled (`gleam lsp`'s pause). */
export const PAUSE_MS = 100;
/** JSON-RPC's error for a method the server lacks. */
const METHOD_NOT_FOUND = -32601;
/** LSP's fields that name a document or a place. */
const URI_KEYS = new Set(["uri", "targetUri", "oldUri", "newUri"]);

type Json = Record<string, unknown>;

/** The server, one step at a time: each answers the messages it sent. */
export interface Server {
  start(params: unknown): Json;
  handle(message: Json): Json[];
  pause(): Json[];
}

/** Rewrites LSP's URI fields of a JSON value with `change`, and a workspace edit's keys. */
export function rewriteUris(value: unknown, change: (uri: string) => string, key = ""): unknown {
  if (typeof value === "string") return URI_KEYS.has(key) ? change(value) : value;
  if (Array.isArray(value)) return value.map((v) => rewriteUris(v, change, key));
  if (typeof value === "object" && value !== null)
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => {
        if (k === "changes" && typeof v === "object" && v !== null && !Array.isArray(v))
          return [
            k,
            Object.fromEntries(
              Object.entries(v).map(([uri, edits]) => [change(uri), rewriteUris(edits, change)]),
            ),
          ];
        return [k, rewriteUris(v, change, k)];
      }),
    );
  return value;
}

/** The server's URI of a host document: its project's module. */
export function toServer(uri: string): string {
  if (!uri.startsWith(HOST)) return uri;
  return SERVER + uri.slice(HOST.length).replace(/\.gleam$/, "") + MODULE;
}

/**
 * Connects `host` (the page, through the frame) and `server` until the worker ends. `version` is
 * Gleam's, for `serverInfo`; `explain` may add to a diagnostic's message (./packages.ts); `close`
 * ends the worker on `exit`.
 */
export function adapt(
  host: Endpoint,
  server: Server,
  {
    version,
    explain = (message) => message,
    close,
  }: { version: string; explain?: (message: string) => string; close(): void },
): void {
  /**
   * The open documents by the server's URI: the host's URI, the version the server has, and
   * whether it changed since the server last compiled.
   */
  const documents = new Map<string, { uri: string; version: number; changed: boolean }>();
  const toHost = (uri: string) =>
    documents.get(uri)?.uri ?? (uri.startsWith(HOST) || uri.startsWith(OUTSIDE) ? uri : OUTSIDE);
  const sendHost = (message: Json) => host.post(JSON.stringify({ jsonrpc: "2.0", ...message }));
  const publish = (uri: string, found: { message: string }[]) => {
    const document = documents.get(uri);
    if (document === undefined) return;
    const diagnostics = found.map((d) => ({ ...d, message: explain(d.message) }));
    sendHost({
      method: "textDocument/publishDiagnostics",
      params: rewriteUris({ uri, version: document.version, diagnostics }, toHost),
    });
  };

  /** Sends the host what a step answered; after a step that compiled, the clean documents. */
  const deliver = (messages: Json[], compiled: boolean) => {
    const published = new Set<string>();
    for (const message of messages) {
      const method = message["method"];
      if (method === undefined) sendHost(rewriteUris(message, toHost) as Json);
      else if (method === "textDocument/publishDiagnostics") {
        const { uri, diagnostics } = message["params"] as {
          uri: string;
          diagnostics: { message: string }[];
        };
        published.add(uri);
        publish(uri, diagnostics);
      }
      // Progress, the server's own requests and its messages to show stay here.
    }
    if (!compiled) return;
    for (const [uri, document] of documents) {
      if (document.changed && !published.has(uri)) publish(uri, []);
      document.changed = false;
    }
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => deliver(server.pause(), true), PAUSE_MS);
  };

  host.listen((text) => {
    const message = JSON.parse(text) as Json;
    const id = message["id"];
    const method = message["method"];
    if (method === "initialize") {
      const params = message["params"] as Json;
      const capabilities = server.start({ ...params, rootUri: SERVER, workspaceFolders: null });
      // The host renames no files.
      delete capabilities["workspace"];
      sendHost({ id, result: { capabilities, serverInfo: { name: "gleam", version } } });
      return;
    }
    if (method === "initialized" || method === "$/cancelRequest") return;
    if (method === "shutdown") {
      clearTimeout(timer);
      sendHost({ id, result: null });
      return;
    }
    if (method === "exit") {
      clearTimeout(timer);
      close();
      return;
    }
    const document = (
      message["params"] as { textDocument?: { uri?: string; version?: number } } | undefined
    )?.textDocument;
    if ((method === "textDocument/didOpen" || method === "textDocument/didChange") && document?.uri)
      documents.set(toServer(document.uri), {
        uri: document.uri,
        version: document.version ?? 0,
        changed: true,
      });
    const toServerMessage = rewriteUris(message, toServer) as Json;
    if (method === "textDocument/didClose" && document?.uri)
      documents.delete(toServer(document.uri));
    const answer = server.handle(toServerMessage);
    if (id === undefined) {
      deliver(answer, false);
      later();
      return;
    }
    // A request the server answers is answered after it compiles what changed; one it lacks
    // compiles nothing and is the worker's to refuse.
    const answered = answer.some((m) => m["method"] === undefined && m["id"] === id);
    deliver(answer, answered);
    if (!answered)
      sendHost({ id, error: { code: METHOD_NOT_FOUND, message: `Unhandled method ${method}` } });
  });
}
