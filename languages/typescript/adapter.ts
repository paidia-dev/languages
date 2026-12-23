/**
 * Between the host and TypeScript's own language server (`tsc --lsp`, ./process.ts): LSP
 * passes through, and the worker adds only what a playground's host needs.
 *
 * - **Documents.** The host's `playground:///<id>/<name>.ts` is `file:///<id>/<name>.ts` for the
 *   server, under the in-memory `/tsconfig.json`, so every document is checked with its
 *   options. LSP's URI fields are rewritten both ways; a place outside the documents (a
 *   library's declarations) reaches the host as `playground://outside/`, as the framework's
 *   bridges do (its D99).
 * - **Diagnostics.** The server offers them to pull (`textDocument/diagnostic`, with
 *   dependencies between files); the host takes them pushed. After each open and change the
 *   worker pulls every open document's diagnostics, the changed one first, since a change to
 *   one document can change another's, and publishes each answer unless a document changed
 *   meanwhile. The server sends no `workspace/diagnostic/refresh` for this.
 * - **Settings.** The editor shows TypeScript's inlay hints with the preferences VS Code's
 *   users set most (`PREFERENCES`), sent at `initialized` and answered to
 *   `workspace/configuration`.
 * - **The server's own requests** (registrations, progress, refreshes) are answered here, with
 *   nothing; its notifications (logs, progress) stay here. Only `workspace/applyEdit` goes to
 *   the host, which applies an edit of the reader's document only (the framework's
 *   docs/protocol.md §4.1.1).
 */
import type { Endpoint } from "@paidia/worker";

const HOST = "playground:///";
const SERVER = "file:///";
const OUTSIDE = "playground://outside/";
/** LSP's fields that name a document or a place. */
const URI_KEYS = new Set(["uri", "rootUri", "targetUri", "scopeUri", "oldUri", "newUri"]);
/** The ids of the worker's own requests to the server, apart from the host's. */
const OWN = "paidia-typescript:";

/**
 * What the editor shows, as VS Code's settings name it: TypeScript's inlay hints, and completions that
 * put in all of a method which a class or an object lacks.
 */
export const PREFERENCES = {
  suggest: {
    classMemberSnippets: { enabled: true },
    objectLiteralMethodSnippets: { enabled: true },
  },
  format: { indentSize: 2 },
  inlayHints: {
    parameterNames: { enabled: "literals", suppressWhenArgumentMatchesName: true },
    parameterTypes: { enabled: true },
    variableTypes: { enabled: true, suppressWhenTypeMatchesName: true },
    propertyDeclarationTypes: { enabled: true },
    functionLikeReturnTypes: { enabled: true },
    enumMemberValues: { enabled: true },
  },
};
const SECTIONS = new Set(["typescript", "js/ts", "javascript"]);

type Json = Record<string, unknown>;
type Id = number | string;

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

const toServer = (uri: string) => (uri.startsWith(HOST) ? SERVER + uri.slice(HOST.length) : uri);

/** Connects `host` (the page, through the frame) and `server` until the worker ends. */
export function adapt(host: Endpoint, server: Endpoint): void {
  /** The open documents by the server's URI: their host URI and version. */
  const documents = new Map<string, { uri: string; version: number }>();
  const own = new Map<string, (message: Json) => void>();
  let next = 0;
  /** Counts the opens and changes: an answer to a pull from before the last one is dropped. */
  let edits = 0;

  const toHost = (uri: string) =>
    documents.get(uri)?.uri ?? (uri.startsWith(HOST) || uri.startsWith(OUTSIDE) ? uri : OUTSIDE);
  const sendServer = (message: Json) => server.post(JSON.stringify(message));
  const sendHost = (message: Json) => host.post(JSON.stringify(message));
  const ask = (method: string, params: unknown, then: (message: Json) => void) => {
    const id = `${OWN}${next++}`;
    own.set(id, then);
    sendServer({ jsonrpc: "2.0", id, method, params });
  };

  /** Pulls a document's diagnostics and publishes them, if no document changed meanwhile. */
  const diagnose = (serverUri: string) => {
    const asked = documents.get(serverUri);
    if (asked === undefined) return;
    const at = edits;
    ask("textDocument/diagnostic", { textDocument: { uri: serverUri } }, (answer) => {
      const now = documents.get(serverUri);
      const result = answer["result"] as { kind?: string; items?: unknown[] } | undefined;
      if (at !== edits || now?.version !== asked.version || result?.kind !== "full") return;
      sendHost({
        jsonrpc: "2.0",
        method: "textDocument/publishDiagnostics",
        params: rewriteUris(
          { uri: serverUri, version: asked.version, diagnostics: result.items ?? [] },
          toHost,
        ),
      });
    });
  };

  host.listen((text) => {
    const message = JSON.parse(text) as Json;
    const method = message["method"];
    const params = message["params"] as Json | undefined;
    if (method === "initialize" && params) {
      own.set(String(message["id"]), (answer) => {
        const result = answer["result"] as { capabilities?: Json } | undefined;
        if (result?.capabilities) {
          // The worker publishes diagnostics; the server's extensions are not the host's.
          delete result.capabilities["diagnosticProvider"];
          delete result.capabilities["experimental"];
        }
        sendHost(answer);
      });
      sendServer({
        ...message,
        params: {
          ...params,
          rootUri: SERVER,
          workspaceFolders: [{ uri: SERVER, name: "playground" }],
        },
      });
      return;
    }
    if (method === "textDocument/didOpen" || method === "textDocument/didChange") {
      const document = params?.["textDocument"] as { uri: string; version: number };
      const serverUri = toServer(document.uri);
      documents.set(serverUri, { uri: document.uri, version: document.version });
      sendServer(rewriteUris(message, toServer) as Json);
      edits++;
      diagnose(serverUri);
      for (const uri of documents.keys()) if (uri !== serverUri) diagnose(uri);
      return;
    }
    if (method === "textDocument/didClose") {
      const document = params?.["textDocument"] as { uri: string };
      sendServer(rewriteUris(message, toServer) as Json);
      documents.delete(toServer(document.uri));
      return;
    }
    sendServer(rewriteUris(message, toServer) as Json);
    if (method === "initialized")
      sendServer({
        jsonrpc: "2.0",
        method: "workspace/didChangeConfiguration",
        params: { settings: Object.fromEntries([...SECTIONS].map((s) => [s, PREFERENCES])) },
      });
  });

  server.listen((text) => {
    const message = JSON.parse(text) as Json;
    const id = message["id"] as Id | undefined;
    const method = message["method"] as string | undefined;
    if (method === undefined) {
      // An answer: to the worker's own request, or to the host's.
      const then = id === undefined ? undefined : own.get(String(id));
      if (then) {
        own.delete(String(id));
        then(message);
      } else sendHost(rewriteUris(message, toHost) as Json);
      return;
    }
    if (id === undefined) return; // The server's notifications: logs and progress.
    if (method === "workspace/applyEdit") {
      sendHost(rewriteUris(message, toHost) as Json);
      return;
    }
    let result: unknown = null;
    if (method === "workspace/configuration") {
      const items = (message["params"] as { items?: { section?: string }[] }).items ?? [];
      result = items.map((item) => (SECTIONS.has(item.section ?? "") ? PREFERENCES : null));
    }
    sendServer({ jsonrpc: "2.0", id, result });
  });
}
