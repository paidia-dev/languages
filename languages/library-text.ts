/**
 * The text of a library's file, for a definition in it (the framework's D187): the worker gives the
 * place as `playground://outside/<path>` and answers the page's `workspace/textDocumentContent` for it
 * from the files it holds. Nothing else of the server's files is given: the path must lie under the
 * library's root, and the page's own documents are never asked for this way.
 */

const OUTSIDE = "playground://outside/";

type Json = Record<string, unknown>;

/** The method the page asks it by. */
export const CONTENT = "workspace/textDocumentContent";

/**
 * The page's address of the server's `uri` if it lies under `root` (a URI that ends in `/`), else
 * nothing; the one address with no path (the framework's D99) is then the caller's.
 */
export function libraryUri(uri: string, root: string): string | undefined {
  if (!uri.startsWith(root) || uri.length === root.length || uri.includes("..")) return undefined;
  return OUTSIDE + uri.slice(root.length);
}

/** The path in an address that `libraryUri` made; nothing for any other. */
export function libraryPath(uri: string): string | undefined {
  try {
    const path = uri.startsWith(OUTSIDE) ? decodeURIComponent(uri.slice(OUTSIDE.length)) : "";
    return path === "" || path.includes("..") ? undefined : path;
  } catch {
    // An address that does not decode is no file.
    return undefined;
  }
}

/**
 * The answer to the page's `workspace/textDocumentContent` (`message`): the text of the file that
 * `read` finds for the path in the address, or `null` where it finds none or the address is not a
 * library's.
 */
export function libraryText(message: Json, read: (path: string) => string | undefined): Json {
  const uri = (message["params"] as { uri?: string } | undefined)?.uri ?? "";
  const path = libraryPath(uri);
  const text = path === undefined ? undefined : read(path);
  return { jsonrpc: "2.0", id: message["id"], result: text === undefined ? null : { text } };
}

/** Says in a server's capabilities that this worker gives a library's text for `playground:` places. */
export function offerLibraryText(capabilities: Json): void {
  const { workspace } = capabilities as { workspace?: Json };
  capabilities["workspace"] = { ...workspace, textDocumentContent: { schemes: ["playground"] } };
}
