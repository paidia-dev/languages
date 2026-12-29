/**
 * Between the host and Zig's language server (./server.ts): LSP passes through, and the worker adds
 * what a playground needs.
 *
 * - **Documents.** Each is a program of its own: the host's `playground:///<id>/<name>.zig` is
 *   `main.zig` in a directory of its own for the server, and the files beside the code are beside it
 *   there, open documents too. LSP's URI fields are rewritten both ways; a place in a file beside the
 *   code has the document's URI with that name (the framework's docs/protocol.md §4.2), and one in
 *   the library is `playground://outside/`.
 * - **Diagnostics.** The server knows a text's syntax, unused names and style. Where it finds no
 *   error, the compiler checks the text once the reader pauses, for types. Both are published
 *   together, so no error comes and goes while the reader types.
 * - **The server's own requests and notifications** (logs, registrations) stay here.
 */
import { applyChanges, renameUris } from "@paidia/protocol";
import type { ServerDiagnostic, Endpoint } from "@paidia/worker";
import { staysHere } from "../native-server.ts";
import type { Json } from "./server.ts";
import { type Beside, Source } from "./source.ts";

const OUTSIDE = "playground://outside/";
const PAUSE_MS = 300;

interface Document {
  uri: string;
  version: number;
  text: string;
  /** Its directory, for the server. */
  root: string;
  firstLine: number;
  files: Beside[];
  /** What the server found in the text. */
  found: ServerDiagnostic[];
  timer?: ReturnType<typeof setTimeout>;
}

/** What the host tells of a document before its text. */
interface Told {
  textDocument: { uri: string };
  firstLine: number;
  files: Beside[];
}

/** A line of the server's hover that leads to files of the library or of the text: one for each declaration it tells of. */
const LINKS = /\n*^Go to (?:\[[^\]]*\]\(file:[^)]*\)(?: \| )?)+[^\S\n]*$/gm;

const encoded = (name: string) => name.split("/").map(encodeURIComponent).join("/");

/** Connects `host` (the page, through the frame) and `server` until the worker ends. */
export function adapt(
  host: Endpoint,
  server: { send(message: Json): Json[] },
  /** What the compiler finds in a text that the server finds no error in. */
  check: (source: Source, uri: string, wanted: () => boolean) => Promise<ServerDiagnostic[]>,
): void {
  const documents = new Map<string, Document>();
  const told = new Map<string, Told>();
  let roots = 0;

  const sendHost = (message: Json) => host.post(JSON.stringify(message));
  const notify = (method: string, params: Json) => deliver({ jsonrpc: "2.0", method, params });

  const serverUri = (uri: string) => {
    const document = documents.get(uri);
    return document ? `${document.root}/main.zig` : uri;
  };
  const hostUri = (uri: string) => {
    for (const { root, uri: own } of documents.values()) {
      if (uri === `${root}/main.zig`) return own;
      if (uri.startsWith(`${root}/`))
        return own.replace(/[^/]*$/, () => uri.slice(root.length + 1));
    }
    return OUTSIDE;
  };

  const publish = (document: Document, more: ServerDiagnostic[]) =>
    sendHost({
      jsonrpc: "2.0",
      method: "textDocument/publishDiagnostics",
      params: {
        uri: document.uri,
        version: document.version,
        diagnostics: [...document.found, ...more],
      },
    });

  /** Publishes what is wrong with a document's newest text. */
  const judge = (document: Document) => {
    clearTimeout(document.timer);
    if (document.found.some((d) => d.severity === 1)) {
      publish(document, []);
      return;
    }
    const { version, text, firstLine, files } = document;
    const wanted = () => documents.get(document.uri) === document && document.version === version;
    document.timer = setTimeout(async () => {
      const found = await check(new Source(text, { firstLine, files }), document.uri, wanted);
      if (wanted()) publish(document, found);
    }, PAUSE_MS);
  };

  /** Gives the server a message; its answers go to the host, its diagnostics to the document. */
  function deliver(message: Json): void {
    for (const said of server.send(message)) {
      if (said["method"] === "textDocument/publishDiagnostics") {
        const { uri, diagnostics } = said["params"] as {
          uri: string;
          diagnostics: ServerDiagnostic[];
        };
        const own = documents.get(hostUri(uri));
        if (own) own.found = renameUris(diagnostics, hostUri);
      } else if (said["method"] === undefined) sendHost(answer(said));
    }
  }

  function answer(said: Json): Json {
    const result = said["result"] as
      | { capabilities?: Json; contents?: { value?: string } }
      | undefined
      | null;
    if (result?.capabilities)
      result.capabilities["experimental"] = {
        playground: { version: 1 },
      };
    if (typeof result?.contents?.value === "string")
      result.contents.value = result.contents.value.replace(LINKS, "");
    return renameUris(said, hostUri);
  }

  /** Opens the files beside the code, and closes those that are gone. */
  const place = (document: Document, files: Beside[]) => {
    const uriOf = (name: string) => `${document.root}/${encoded(name)}`;
    for (const { name } of document.files)
      if (name.endsWith(".zig"))
        notify("textDocument/didClose", { textDocument: { uri: uriOf(name) } });
    document.files = files;
    for (const { name, text } of files)
      if (name.endsWith(".zig"))
        notify("textDocument/didOpen", {
          textDocument: { uri: uriOf(name), languageId: "zig", version: 1, text },
        });
  };

  const changed = (document: Document) => {
    const { files = [], firstLine = 0 } = told.get(document.uri) ?? {};
    document.firstLine = firstLine;
    if (JSON.stringify(files) !== JSON.stringify(document.files)) place(document, files);
  };

  host.listen((received) => {
    const message = JSON.parse(received) as Json;
    const { method } = message;
    const params = (message["params"] ?? {}) as Json;
    const uri = (params["textDocument"] as { uri?: string } | undefined)?.uri ?? "";
    if (method === "playground/documentContext") {
      told.set(uri, params as unknown as Told);
      return;
    }
    if (method === "initialize") {
      const capabilities = (params["capabilities"] ?? {}) as { workspace?: unknown };
      // No settings are asked for, and no folder is there.
      const { workspace: _, ...own } = capabilities;
      deliver({ ...message, params: { processId: null, rootUri: null, capabilities: own } });
      return;
    }
    if (method === "textDocument/didOpen") {
      const { version, text } = params["textDocument"] as { version: number; text: string };
      const root = `file:///p${++roots}`;
      const document: Document = { uri, version, text, root, firstLine: 0, files: [], found: [] };
      documents.set(uri, document);
      changed(document);
      deliver(renameUris(message, serverUri));
      judge(document);
      return;
    }
    const document = documents.get(uri);
    if (method === "textDocument/didChange" && document) {
      document.version = (params["textDocument"] as { version: number }).version;
      document.text = applyChanges(
        document.text,
        params["contentChanges"] as Parameters<typeof applyChanges>[1],
      );
      changed(document);
      deliver(renameUris(message, serverUri));
      judge(document);
      return;
    }
    if (method === "textDocument/didClose" && document) {
      clearTimeout(document.timer);
      place(document, []);
      deliver(renameUris(message, serverUri));
      documents.delete(uri);
      told.delete(uri);
      return;
    }
    if (staysHere(message, (answer) => host.post(JSON.stringify(answer)))) return;
    deliver(renameUris(message, serverUri));
  });
}
