/**
 * Between the host and Dart's own language server (./engine/server.dart, ./lsp.ts): LSP passes
 * through, and the worker adds only what a playground's host needs.
 *
 * - **Documents.** Each is a program of its own: the host's `playground:///<id>/<name>.dart` is
 *   `main.dart` in a directory of its own for the server. LSP's URI fields are rewritten both ways; a
 *   place in the SDK's libraries reaches the host as `playground://outside/<path under /sdk>`, and
 *   the host asks this worker for its text (`workspace/textDocumentContent`, the framework's D187);
 *   any other place outside the documents as `playground://outside/`, as the framework's bridges do
 *   (its D99). Completion offers nothing of another document.
 * - **Settings** answer `workspace/configuration`, which the server asks only of a client that says
 *   it has some: `initialize` says so, whatever the host says.
 * - **The server's own requests** (registrations, progress) are answered here, with nothing; its
 *   notifications stay here, but for the documents' diagnostics. Only `workspace/applyEdit` goes to
 *   the host, which applies an edit of the reader's document only (the framework's
 *   docs/protocol.md §4.1.1).
 */
import { renameUris } from "@paidia/protocol";
import type { Endpoint } from "@paidia/worker";
import { CONTENT, libraryText, libraryUri, offerLibraryText } from "../library-text.ts";
import { staysHere } from "../native-server.ts";
import { MAIN } from "./places.ts";

/** Where the documents are for the server. */
export const ROOT = "/play";

const FOLDER = `file://${ROOT}`;
const OUTSIDE = "playground://outside/";
/** The SDK's libraries: `/sdk/lib/core/list.dart`. */
const SDK = "/sdk/";

/** The server's settings that differ from its defaults. */
const SETTINGS = {
  enableSnippets: true,
  documentation: "full",
  // The editor shows the types the code leaves out, as the TypeScript package's does.
  inlayHints: { parameterNames: "none", typeArguments: false },
};

type Json = Record<string, unknown>;

/**
 * A completion that would import another document. To a page, which asks for the details later, its `data` names the
 * file to import (`file:///play/p2/main.dart`) beside the document it is for (`file`); to a client that cannot,
 * its words do: `Auto import from '../p2/main.dart'`.
 */
const ofAnother = (item: unknown): boolean => {
  const text = JSON.stringify(item);
  const own = /"file":"\/play\/(p\d+)\//.exec(text)?.[1];
  const named = text.matchAll(/['"](?:\.\.\/|file:\/\/\/play\/)(p\d+)\//g);
  return [...named].some(([, root]) => root !== own);
};

/** A quick fix that would import another document, by the path that it writes: `import '../p1/main.dart';`. */
const importsAnother = (action: unknown): boolean =>
  /['"]\.\.\/p\d+\//.test(JSON.stringify(action));

/** A type that the server could not tell, which it calls by a name of its own. */
const isUnknown = (hint: unknown): boolean => /\bInvalidType\b/.test(JSON.stringify(hint));

/** What the reader is not shown of the answers to these requests, by method. */
const CHANGED: Record<string, (result: Json | unknown[]) => unknown> = {
  "textDocument/completion": (result) =>
    Array.isArray(result) || !Array.isArray(result["items"])
      ? result
      : { ...result, items: result["items"].filter((item) => !ofAnother(item)) },
  "textDocument/codeAction": (result) =>
    Array.isArray(result) ? result.filter((action) => !importsAnother(action)) : result,
  "textDocument/inlayHint": (result) =>
    Array.isArray(result) ? result.filter((hint) => !isUnknown(hint)) : result,
  // `Declared in *p1/main.dart*`: the directory is the server's alone.
  "textDocument/hover": (result) =>
    JSON.parse(JSON.stringify(result).replace(/(?<=\*)p\d+\/(?=main\.dart\*)/g, "")) as unknown,
};

/**
 * Connects `host` (the page, through the frame) and `server` until the worker ends. `read` gives the
 * text of a file of the server's, by its path, for a definition in the SDK.
 */
export function adapt(
  host: Endpoint,
  server: Endpoint,
  read: (path: string) => string | undefined,
): void {
  /** The documents' URIs, each way. A closed one keeps its directory for when it opens again. */
  const toServer = new Map<string, string>();
  const toHost = new Map<string, string>();
  /** What changes the answers to the requests that wait, by id. */
  const changing = new Map<unknown, (result: Json | unknown[]) => unknown>();

  const serverUri = (uri: string): string => {
    if (!uri.startsWith("playground:")) return uri;
    let known = toServer.get(uri);
    if (known === undefined) {
      known = `${FOLDER}/p${toServer.size + 1}/${MAIN}`;
      toServer.set(uri, known);
      toHost.set(known, uri);
    }
    return known;
  };
  const hostUri = (uri: string): string =>
    toHost.get(uri) ?? libraryUri(uri, `file://${SDK}`) ?? OUTSIDE;
  const sendServer = (message: unknown) => server.post(JSON.stringify(message));
  const sendHost = (message: unknown) => host.post(JSON.stringify(message));

  host.listen((text) => {
    const message = JSON.parse(text) as Json;
    if (message["method"] === "initialize") {
      const params = message["params"] as { capabilities?: { workspace?: Json } } | undefined;
      const capabilities = params?.capabilities;
      message["params"] = {
        ...params,
        capabilities: {
          ...capabilities,
          workspace: { ...capabilities?.workspace, configuration: true },
        },
        processId: null,
        rootUri: FOLDER,
        workspaceFolders: [{ uri: FOLDER, name: "play" }],
        initializationOptions: {
          suggestFromUnimportedLibraries: true,
          // It leaves out the libraries it has not looked at within 0.1 s otherwise, which a browser
          // with other work does not reach the first time.
          completionBudgetMilliseconds: 2000,
        },
      };
      sendServer(message);
      return;
    }
    if (message["method"] === CONTENT) {
      sendHost(libraryText(message, (path) => read(SDK + path)));
      return;
    }
    if (staysHere(message, sendHost)) return;
    const change = CHANGED[message["method"] as string];
    if (change) changing.set(message["id"], change);
    sendServer(renameUris(message, serverUri));
  });

  server.listen((text) => {
    const message = JSON.parse(text) as Json;
    const { id, method } = message;
    if (method === undefined) {
      const result = message["result"] as Json | unknown[] | null | undefined;
      const change = changing.get(id);
      changing.delete(id);
      if (change && result) message["result"] = change(result);
      // The server's own extensions are not the host's.
      const { capabilities } = (result ?? {}) as { capabilities?: Json };
      if (capabilities) {
        delete capabilities["experimental"];
        offerLibraryText(capabilities);
      }
      sendHost(renameUris(message, hostUri));
      return;
    }
    if (id === undefined) {
      const uri = (message["params"] as { uri?: string } | undefined)?.uri ?? "";
      if (method === "textDocument/publishDiagnostics" && toHost.has(uri))
        sendHost(renameUris(message, hostUri));
      return;
    }
    if (method === "workspace/applyEdit") {
      sendHost(renameUris(message, hostUri));
      return;
    }
    const items = (message["params"] as { items?: unknown[] } | undefined)?.items ?? [];
    const result = method === "workspace/configuration" ? items.map(() => SETTINGS) : null;
    sendServer({ jsonrpc: "2.0", id, result });
  });
}
