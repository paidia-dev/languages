/**
 * A language server that comes back after an error that ends it (./guard.ts). It stands between
 * ./adapter.ts and the server, and knows how the session began and the open documents. It starts
 * another server and opens the documents one at a time: one that ends this server too is left out
 * until it changes, with the reason as its diagnostic. A request that waited gets an error.
 *
 * Diagnostics go on with the document's version, which Dart's server leaves out.
 */
import type { Endpoint } from "@paidia/worker";
import { end, reason } from "./guard.ts";

/**
 * Starts a server that sends to `output`, and answers what sends to it. `failed` hears of the error
 * that ends it.
 */
export type Start = (
  output: (message: string) => void,
  failed: (error: unknown) => void,
) => Promise<(message: string) => void>;

interface Document {
  uri: string;
  version: number;
  text: string;
}
interface Message {
  id?: number | string | null;
  method?: string;
  params?: {
    textDocument?: Document;
    contentChanges?: { text: string }[];
    uri?: string;
    version?: number | undefined;
  };
  result?: { capabilities?: { textDocumentSync?: unknown } } | null;
}

const PUBLISH = "textDocument/publishDiagnostics";
const INTERNAL_ERROR = -32603;

export async function lasting(start: Start): Promise<Endpoint> {
  let handler = (_message: string) => {};
  let server = (_message: string) => {};
  /** Whether the server takes the host's messages; `queue` holds them until it does. */
  let ready = false;
  let queue: string[] = [];
  /** `initialize` and `initialized`. */
  const session: Message[] = [];
  const open = new Map<string, Document>();
  const leftOut = new Set<string>();
  /** The requests that wait for an answer. */
  const waiting = new Set<Message["id"]>();
  /** Hears what the server says while the documents are opened again. */
  let heard: ((message: Message) => void) | undefined;

  const json = (message: object) => JSON.stringify({ jsonrpc: "2.0", ...message });
  const tell = (message: object) => handler(json(message));

  const fromServer = (text: string) => {
    const message = JSON.parse(text) as Message;
    heard?.(message);
    if (message.method === undefined && !waiting.delete(message.id)) return;
    const capabilities = message.result?.capabilities;
    // A change brings the whole text, with which a document is opened again.
    if (capabilities) capabilities.textDocumentSync = { openClose: true, change: 1 };
    const published = message.method === PUBLISH ? message.params : undefined;
    if (published) published.version = open.get(published.uri ?? "")?.version;
    handler(capabilities || published ? JSON.stringify(message) : text);
  };

  /** Passes a message on to a server that is ready. */
  const pass = (message: Message, text: string) => {
    const { id, method, params } = message;
    const document = params?.textDocument;
    const uri = document?.uri ?? "";
    if (method === "initialize" || method === "initialized") session.push(message);
    if (document && method === "textDocument/didOpen") open.set(uri, document);
    if (document && method === "textDocument/didChange") {
      const textDocument = {
        ...open.get(uri),
        ...document,
        text: params?.contentChanges?.at(-1)?.text ?? "",
      };
      open.set(uri, textDocument);
      if (leftOut.delete(uri))
        return server(json({ method: "textDocument/didOpen", params: { textDocument } }));
    }
    const isOut = leftOut.has(uri);
    if (method === "textDocument/didClose") {
      open.delete(uri);
      leftOut.delete(uri);
    }
    if (isOut) return id === undefined ? undefined : tell({ id, result: null });
    if (id !== undefined) waiting.add(id);
    server(text);
  };
  const receive = (text: string) => {
    const message = JSON.parse(text) as Message;
    // An answer to the server itself, which may wait for it before it goes on.
    if (message.method === undefined) server(text);
    else if (ready) pass(message, text);
    else queue.push(text);
  };

  /** Starts a server with the session and its documents. Answers the document that ended it, if one did. */
  const begun = async (): Promise<string | undefined> => {
    let latest: string | undefined;
    let isOver = false;
    let wake = () => {};
    server = await start(fromServer, (error) => {
      if (ready) void again(error).catch(end);
      else if (latest === undefined) end(error);
      isOver = true;
      wake();
    });
    /** Sends a message, and waits for what the server says to it or for its end. */
    const said = (message: Message, isIt: (said: Message) => boolean) =>
      new Promise<void>((resolve) => {
        wake = resolve;
        heard = (message) => isIt(message) && resolve();
        server(json(message));
      });
    const [initialize, ...rest] = session;
    if (initialize) await said(initialize, ({ id }) => id === initialize.id);
    for (const message of rest) server(json(message));
    for (const [uri, textDocument] of open) {
      if (leftOut.has(uri)) continue;
      // An end between two documents comes from the former.
      if (isOver) return latest;
      latest = uri;
      await said(
        { method: "textDocument/didOpen", params: { textDocument } },
        ({ method, params }) => method === PUBLISH && params?.uri === uri,
      );
      if (isOver) return latest;
    }
    heard = undefined;
    ready = true;
    const held = queue;
    queue = [];
    for (const text of held) receive(text);
    return undefined;
  };

  const again = async (error: unknown) => {
    ready = false;
    const message = `Dart's language server failed: ${reason(error)}`;
    for (const id of waiting) tell({ id, error: { code: INTERNAL_ERROR, message } });
    waiting.clear();
    for (let uri = await begun(); uri !== undefined; uri = await begun()) {
      leftOut.add(uri);
      const start = { line: 0, character: 0 };
      const diagnostic = { range: { start, end: start }, severity: 1, source: "dart", message };
      const version = open.get(uri)?.version;
      tell({ method: PUBLISH, params: { uri, version, diagnostics: [diagnostic] } });
    }
  };

  await begun();
  return {
    post: receive,
    listen: (given) => {
      handler = given;
    },
  };
}
