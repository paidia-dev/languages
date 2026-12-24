/**
 * Between the host and Go's own language server (gopls, ./lsp.ts): LSP passes through, and the
 * worker adds only what a playground's host needs.
 *
 * - **Documents.** Each is a program of its own, so a package of its own: the host's
 *   `playground:///<id>/<name>.go` is `main.go` in a directory of its own of the module
 *   `/play` for the server. LSP's URI fields are rewritten both ways; a place outside the documents
 *   (the library's sources) reaches the host as `playground://outside/`, as the framework's bridges
 *   do (its D99).
 * - **An import that is not there** has the run's message (./library.ts, `notThere`).
 * - **Settings** go at `initialize` and answer `workspace/configuration`.
 * - **The server's own requests** (registrations, progress) are answered here, with nothing; its
 *   notifications (logs, progress) stay here, but for the documents' diagnostics. Only
 *   `workspace/applyEdit` goes to the host, which applies an edit of the reader's document only
 *   (the framework's docs/protocol.md §4.1.1).
 */
import { renameUris } from "@paidia/protocol";
import type { Diagnostic, Endpoint } from "@paidia/worker";
import { CONTENT, libraryText, libraryUri, offerLibraryText } from "../library-text.ts";
import { staysHere } from "../native-server.ts";
import { LIBRARY, WORKSPACE } from "./go-command.ts";
import { isInternal } from "./imports.ts";
import { notThere } from "./library.ts";

const ROOT = `file://${WORKSPACE}`;
const OUTSIDE = "playground://outside/";
const IN_LIBRARY = `file://${LIBRARY}`;

/** gopls's settings that differ from its defaults. */
const SETTINGS = {
  // Nothing is downloaded, so no module has a known vulnerability to look for.
  vulncheck: "Off",
  // Lenses run commands of the server, which the host does not offer.
  codelenses: {},
  // The editor shows types and values the code leaves out, as the TypeScript package's does.
  hints: {
    assignVariableTypes: true,
    constantValues: true,
    functionTypeParameters: true,
    rangeVariableTypes: true,
  },
};

type Json = Record<string, unknown>;

const MISSING = /^could not import (\S+) \(no required module provides package /;

/**
 * Connects `host` (the page, through the frame) and `server` until the worker ends. `there` names the
 * site's own libraries for the message about an import that is not there, and `read` gives the text
 * of a file of the server's, by its path, for a definition in the standard library.
 */
export function adapt(
  host: Endpoint,
  server: Endpoint,
  there: string,
  read: (path: string) => string | undefined,
): void {
  /** The documents' URIs, each way. A closed one keeps its directory for when it opens again. */
  const toServer = new Map<string, string>();
  const toHost = new Map<string, string>();
  let initialize: unknown;

  const serverUri = (uri: string): string => {
    if (!uri.startsWith("playground:")) return uri;
    let known = toServer.get(uri);
    if (known === undefined) {
      known = `${ROOT}/p${toServer.size + 1}/main.go`;
      toServer.set(uri, known);
      toHost.set(known, uri);
    }
    return known;
  };
  const hostUri = (uri: string): string =>
    toHost.get(uri) ?? libraryUri(uri, IN_LIBRARY) ?? OUTSIDE;
  const sendServer = (message: unknown) => server.post(JSON.stringify(message));
  const sendHost = (message: unknown) => host.post(JSON.stringify(message));

  host.listen((text) => {
    const message = JSON.parse(text) as Json;
    if (message["method"] === "initialize") {
      initialize = message["id"];
      message["params"] = {
        ...(message["params"] as Json | undefined),
        processId: null,
        rootUri: ROOT,
        workspaceFolders: [{ uri: ROOT, name: "play" }],
        initializationOptions: SETTINGS,
      };
      sendServer(message);
      return;
    }
    if (message["method"] === CONTENT) {
      sendHost(libraryText(message, (path) => read(LIBRARY + path)));
      return;
    }
    if (staysHere(message, sendHost)) return;
    sendServer(renameUris(message, serverUri));
  });

  server.listen((text) => {
    const message = JSON.parse(text) as Json;
    const { id, method } = message;
    if (method === undefined) {
      const result = message["result"] as { capabilities?: Json } | undefined;
      // gopls's own extensions are not the host's.
      if (id === initialize && result?.capabilities) {
        delete result.capabilities["experimental"];
        offerLibraryText(result.capabilities);
      }
      sendHost(renameUris(message, hostUri));
      return;
    }
    if (id === undefined) {
      const params = message["params"] as { uri?: string; diagnostics?: Diagnostic[] } | undefined;
      if (method === "textDocument/publishDiagnostics" && toHost.has(params?.uri ?? "")) {
        for (const found of params?.diagnostics ?? []) {
          const missing = MISSING.exec(found.message)?.[1];
          if (missing !== undefined && !isInternal(missing))
            found.message = notThere(missing, there);
        }
        sendHost(renameUris(message, hostUri));
      }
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
