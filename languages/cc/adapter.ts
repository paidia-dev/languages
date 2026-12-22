/**
 * Between the host and clangd (./clangd.ts): LSP passes through, and the worker adds only what a
 * playground's host needs.
 *
 * - **Documents.** Each is a program of its own: the host's `playground:///<path>.cpp` is
 *   `file:///<path>/main.cpp` for clangd, with its own compile command, clangd's extension
 *   `compilationDatabaseChanges`. LSP's URI fields are rewritten both ways; a place outside the
 *   documents (a header) reaches the host as `playground://outside/`, as the framework's bridges
 *   do (its D99).
 * - **One thing at a time.** clangd runs without threads and does each message to its end before
 *   it asks for the next (`next`), so the messages wait here, where those that came meanwhile can
 *   still be spared: of several changes to a document with nothing between them only the last
 *   counts, and a request that the host cancelled is not made.
 * - **Diagnostics** take the longest: the whole text is checked. A change is sent without asking
 *   for them (`wantDiagnostics`, another extension), so that a completion after it comes at once;
 *   they are asked for once the host has sent nothing for `PAUSE_MS`.
 * - **The standard library's modules.** A text that imports `std` gets it, compiled, in its
 *   compile command; `modules` gets it the first time.
 * - **Notes** ("previous definition is here") are part of the message they belong to, as
 *   ./diagnostics.ts has them; clangd would write line numbers there, hidden lines included.
 * - **A completion** has the name alone as its label, by which the editor filters, and the whole
 *   declaration as its detail, as ./completion.ts has it.
 * - **`exit`** ends the worker here: clangd would start a thread to watch its own end.
 */
import type { Range } from "@paidia/protocol";
import type { Endpoint } from "@paidia/worker";
import { rewriteUris } from "../typescript/adapter.ts";
import { NOTES, noted } from "./diagnostics.ts";

const HOST = "playground:///";
const OUTSIDE = "playground://outside/";
/** How long the host is quiet before the changed texts are checked. */
export const PAUSE_MS = 250;
/**
 * What clang adds to a pointer that a function of the C library must not get as null, once or
 * twice. The headers do not say it, and it hides the type.
 */
const NONNULL = /(\*(?:(?:__)?restrict)?)(?: _Nonnull)+/g;
/** LSP's error for a request its client cancelled. */
const CANCELLED = -32800;

type Json = Record<string, unknown>;

interface Published {
  range: Range;
  message: string;
  relatedInformation?: { location: { uri: string; range: Range }; message: string }[];
}

interface Item {
  label: string;
  labelDetails?: { detail?: string };
  detail?: string;
}

export interface Program {
  /** Who answers, as ./lsp.ts says it: the package's language and the compiler's release. */
  serverInfo: { name: string; version: string };
  /** What clangd calls a document's text: "main.cpp". */
  main: string;
  /** The options that name the modules a text imports; gets them. */
  modules(text: string): Promise<string[]>;
  /** clang's command for `file`. */
  command(file: string, modules: string[]): string[];
  /** Called with the path of a document's text when it opens: its directory has to exist. */
  opened(path: string): void;
  close(): void;
}

/** clangd gives the type that a function returns, its name and its parameters each apart. */
function complete({ labelDetails, ...item }: Item): Item {
  const type = item.detail ?? "";
  const parameters = labelDetails?.detail ?? "";
  if (type === "" && parameters === "") return item;
  return { ...item, detail: `${type} ${item.label}${parameters}`.trim() };
}

/** A diagnostic of the document `uri` with its notes in its message. */
function withNotes({ relatedInformation, ...of }: Published, uri: string, text: string): Published {
  const lines = text.split(/\r\n|\r|\n/);
  const notes = (relatedInformation ?? []).map(({ location, message }) => {
    const { line } = location.range.start;
    return noted(message, location.uri === uri && line !== of.range.start.line ? lines[line] : "");
  });
  return { ...of, message: of.message + [...new Set(notes)].slice(0, NOTES).join("") };
}

/** Connects `host` to clangd: gives what clangd asks its next message of, and tells it the last. */
export function adapt(
  host: Endpoint,
  { serverInfo, main, modules, command, opened, close }: Program,
): { next(): Promise<string>; answer(message: string): void } {
  const queue: Json[] = [];
  /** The open documents by clangd's URI. */
  const documents = new Map<
    string,
    { uri: string; version: number; text: string; modules: string }
  >();
  /** The changed documents whose diagnostics are not asked for yet. */
  const unchecked = new Set<string>();
  let arrived = () => {};

  const path = (uri: string) => `/${uri.slice(HOST.length).replace(/\.\w+$/, "")}/${main}`;
  const toServer = (uri: string) => (uri.startsWith(HOST) ? `file://${path(uri)}` : uri);
  const toHost = (uri: string) => documents.get(uri)?.uri ?? OUTSIDE;
  const documentOf = (message: Json) =>
    (message["params"] as { textDocument?: { uri: string; version: number; text?: string } })
      .textDocument;
  const post = (message: Json) => host.post(JSON.stringify({ jsonrpc: "2.0", ...message }));

  host.listen((text) => {
    const message = JSON.parse(text) as Json;
    if (message["method"] === "exit") return close();
    if (message["method"] === "$/cancelRequest") {
      const { id } = message["params"] as { id: unknown };
      const at = queue.findIndex((m) => m["id"] === id);
      if (at < 0) return;
      queue.splice(at, 1);
      return post({ id, error: { code: CANCELLED, message: "cancelled" } });
    }
    queue.push(message);
    arrived();
  });

  /** Waits for a message; for `ms` at most, if given. */
  const wait = (ms?: number) =>
    new Promise<void>((resolve) => {
      arrived = resolve;
      if (ms !== undefined) setTimeout(resolve, ms);
    });

  /** The next message as it came, or the question for diagnostics. */
  const take = async (): Promise<Json> => {
    // What the host sent while clangd was at work arrives first.
    await new Promise((resolve) => setTimeout(resolve));
    while (queue.length === 0) {
      const [uri] = unchecked;
      await wait(uri === undefined ? undefined : PAUSE_MS);
      if (queue.length > 0 || uri === undefined) continue;
      unchecked.delete(uri);
      const version = documents.get(uri)?.version;
      return {
        jsonrpc: "2.0",
        method: "textDocument/didChange",
        params: { textDocument: { uri, version }, contentChanges: [], wantDiagnostics: true },
      };
    }
    const message = queue.shift() as Json;
    if (message["method"] !== "textDocument/didChange") return message;
    const uri = documentOf(message)?.uri;
    const newer = queue[0];
    return newer?.["method"] === "textDocument/didChange" && documentOf(newer)?.uri === uri
      ? take()
      : message;
  };

  /** A message for clangd; before a text whose compile command is new, that command. */
  const ready: Json[] = [];
  const prepare = async (message: Json) => {
    const { method } = message;
    if (method === "initialize") {
      const params = message["params"] as Json;
      const { textDocument, ...others } = (params["capabilities"] ?? {}) as { textDocument?: Json };
      const capabilities = {
        ...others,
        textDocument: {
          ...textDocument,
          publishDiagnostics: {
            ...(textDocument?.["publishDiagnostics"] as Json),
            relatedInformation: true,
          },
          // What follows a completion's name apart from it, for `complete`.
          completion: {
            ...(textDocument?.["completion"] as Json),
            completionItem: {
              ...(textDocument?.["completion"] as { completionItem?: Json })?.completionItem,
              labelDetailsSupport: true,
            },
          },
          // A signature's parameters as text, not as places in a label that `answer` changes.
          signatureHelp: { signatureInformation: { documentationFormat: ["markdown"] } },
          // A fix as its edits, not as a command of clangd's.
          codeAction: { codeActionLiteralSupport: { codeActionKind: { valueSet: ["quickfix"] } } },
        },
      };
      ready.push({
        ...message,
        params: { ...params, capabilities, rootUri: null, workspaceFolders: null },
      });
      return;
    }
    const document = message["params"] ? documentOf(message) : undefined;
    const changed = rewriteUris(message, toServer) as Json;
    ready.push(changed);
    if (!document) return;
    const uri = toServer(document.uri);
    if (method === "textDocument/didClose") {
      documents.delete(uri);
      unchecked.delete(uri);
    }
    const params = changed["params"] as Json;
    let text = document.text;
    if (method === "textDocument/didChange" && document.uri.startsWith(HOST)) {
      text = (params["contentChanges"] as { text: string }[]).at(-1)?.text;
      params["wantDiagnostics"] = false;
      unchecked.add(uri);
    }
    if (text === undefined) return;
    // A module that does not load is clangd's to report where the text imports it; the next
    // change tries again.
    const imported = await modules(text).catch((error: unknown) => {
      console.warn(error);
      return [];
    });
    const before = documents.get(uri);
    documents.set(uri, {
      uri: document.uri,
      version: document.version,
      text,
      modules: imported.join(" "),
    });
    if (before?.modules === imported.join(" ")) return;
    const file = path(document.uri);
    opened(file);
    const entry = { workingDirectory: "/", compilationCommand: command(file, imported) };
    ready.unshift({
      jsonrpc: "2.0",
      method: "workspace/didChangeConfiguration",
      params: { settings: { compilationDatabaseChanges: { [file]: entry } } },
    });
  };

  return {
    next: async () => {
      while (ready.length === 0) await prepare(await take());
      return JSON.stringify(ready.shift());
    },
    answer: (sent) => {
      const message = JSON.parse(sent.replace(NONNULL, "$1")) as Json;
      const result = message["result"] as
        | { capabilities?: Json; serverInfo?: Json; items?: Item[] }
        | undefined;
      if (result?.serverInfo) result.serverInfo = serverInfo;
      if (result?.items) result.items = result.items.map(complete);
      // The whole text with each change: the worker reads what it imports.
      if (result?.capabilities?.["textDocumentSync"])
        result.capabilities["textDocumentSync"] = { openClose: true, change: 1 };
      const params = (message["params"] ?? {}) as { uri?: string; diagnostics?: Published[] };
      const { uri, diagnostics } = params;
      const text = documents.get(uri ?? "")?.text ?? "";
      if (uri !== undefined && diagnostics)
        params.diagnostics = diagnostics.map((d) => withNotes(d, uri, text));
      if (message["method"] !== undefined && message["id"] !== undefined)
        // clangd's own requests (progress, refreshes): nothing here answers them with more.
        ready.push({ jsonrpc: "2.0", id: message["id"], result: null });
      // A document that closed has no diagnostics to publish.
      else if (uri === undefined || documents.has(uri))
        host.post(JSON.stringify(rewriteUris(message, toHost)));
    },
  };
}
