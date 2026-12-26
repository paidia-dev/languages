/**
 * Between the host and clangd (./clangd.ts): LSP passes through, and the worker adds only what a
 * playground's host needs.
 *
 * - **Documents.** Each is a program of its own: the host's `playground:///<path>.cpp` is
 *   `file:///<path>/main.cpp` for clangd, with its own compile command, clangd's extension
 *   `compilationDatabaseChanges`. LSP's URI fields are rewritten both ways; a place outside the
 *   documents (a header) reaches the host as `playground://outside/`, as the framework's bridges
 *   do (its D99).
 * - **Files beside the code** are in the document's directory in clangd's memory, where `#include "…"`
 *   finds them. A place in one has the document's URI with its name (the framework's docs/protocol.md
 *   §4.2); an error in one is at the `#include`, with the file's name and line. A source beside the code is
 *   compiled at a run only. clangd renames in the document alone: where a header beside the code has the
 *   name, the answer gets the edit there too, and the host, which changes the document only, refuses it whole.
 * - **No other document.** clangd has one index of the names in all documents, and takes a function of
 *   another playground with the same name for the same one. What an answer says of other documents is left
 *   out (`isForeign`). Where that was all, a definition is the declaration, or the name asked about. The
 *   index is as old as the last check, and clangd refuses a rename that it no longer fits: before one the
 *   changed documents are checked, and a document is emptied before it closes. The index keeps one place for
 *   a name: while another playground has the same classes, the references and the definitions of a virtual
 *   method leave out some of the document's own. A rename has them all.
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
 * - **clangd ends** on a text that is too much for it, a template without its base case, say: that
 *   fills the browser's stack. A new one starts (`restart`), and the page's other documents and runs
 *   notice nothing. It gets each document again with the next message about it; the text that ended
 *   the last one stays out, with one diagnostic that says why, until it changes.
 * - **`exit`** ends the worker here: clangd would start a thread to watch its own end.
 */
import { type Range, renameUris } from "@paidia/protocol";
import type { Endpoint } from "@paidia/worker";
import { others } from "../beside.ts";
import { staysHere } from "../native-server.ts";
import type { BesideFiles } from "./beside.ts";
import { inHeader, NOTES, noted, stopped } from "./diagnostics.ts";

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
/** The id of the `initialize` that a new clangd gets: the host has its answer already. */
const AGAIN = "again";
const RENAME = "textDocument/rename";
const DEFINITION = "textDocument/definition";
const DECLARATION = "textDocument/declaration";
/** Gives the range of the name itself. */
const NAME = "textDocument/prepareRename";
/**
 * What clangd is asked before a request, under ids of the adapter's own: where the name is from. For a
 * definition, what to answer instead if it is in another document, the best first.
 */
const ORIGINS: Record<string, string[]> = {
  [RENAME]: [DEFINITION, DECLARATION],
  [DEFINITION]: [DECLARATION, NAME],
};
const OWN = new Set(Object.values(ORIGINS).flat());
const isOwn = (id: unknown) => typeof id === "string" && OWN.has(id);

type Json = Record<string, unknown>;

interface Published {
  range: Range;
  message: string;
  relatedInformation?: { location: { uri: string; range: Range }; message: string }[];
}

interface Document {
  uri: string;
  languageId: string;
  version: number;
  text: string;
  modules: string[];
  /** clangd has it. */
  open: boolean;
  /** The last text clangd checked to its end. */
  checked?: string | undefined;
  /** clangd ended on this text. */
  refused?: boolean;
}

interface Place {
  uri: string;
  range: Range;
}

/** What clangd answers a rename with, whatever the client can take. */
interface WorkspaceEdit {
  changes?: Record<string, object[]>;
}

interface Item {
  label: string;
  labelDetails?: { detail?: string };
  detail?: string;
  textEdit?: { range: object; newText: string };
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
  /** Puts the files beside a document into its directory; whether something changed there. */
  place(directory: string, files: BesideFiles): boolean;
  close(): void;
}

/**
 * clangd gives the type that a function returns, its name and its parameters each apart; and the body
 * of a statement (`if (…) {`) as a line that is not set in.
 */
function complete({ labelDetails, ...item }: Item): Item {
  if (item.textEdit) item.textEdit.newText = item.textEdit.newText.replace(/\{\n(?=\$)/g, "{\n\t");
  const type = item.detail ?? "";
  const parameters = labelDetails?.detail ?? "";
  if (type === "" && parameters === "") return item;
  return { ...item, detail: `${type} ${item.label}${parameters}`.trim() };
}

/** What clangd puts before an error of a header, at the `#include` that leads to it. */
const IN_HEADER = /^In included file: /;

const directoryOf = (path: string) => path.slice(0, path.lastIndexOf("/"));
const encoded = (name: string) => name.split("/").map(encodeURIComponent).join("/");

/** A diagnostic of the document `uri` with its notes in its message. */
function withNotes({ relatedInformation, ...of }: Published, uri: string, text: string): Published {
  const lines = text.split(/\r\n|\r|\n/);
  const directory = `${directoryOf(uri)}/`;
  const [first] = relatedInformation ?? [];
  if (first && IN_HEADER.test(of.message) && first.location.uri.startsWith(directory)) {
    const { uri: header, range } = first.location;
    const name = decodeURIComponent(header.slice(directory.length));
    const message = of.message.replace(IN_HEADER, "");
    return { ...of, message: inHeader(name, range.start.line + 1, message) };
  }
  const notes = (relatedInformation ?? []).map(({ location, message }) => {
    const { line } = location.range.start;
    return noted(message, location.uri === uri && line !== of.range.start.line ? lines[line] : "");
  });
  return { ...of, message: of.message + [...new Set(notes)].slice(0, NOTES).join("") };
}

export interface Server {
  /** The next message for clangd. */
  next(): Promise<string>;
  /** A message of clangd's. */
  answer(message: string): void;
  /**
   * clangd ended on its last message, for the reason `why`: what `next` gives now is for a new one.
   * False if that message was about no document: a new one would end the same way.
   */
  restart(why: string): boolean;
}

/** Connects `host` to clangd. */
export function adapt(
  host: Endpoint,
  { serverInfo, main, modules, command, opened, place, close }: Program,
): Server {
  const queue: Json[] = [];
  /** The host's `initialize`, as clangd got it. */
  let started: Json | undefined;
  /** What clangd is at work on. */
  let current: Json | undefined;
  /** The host's open documents by clangd's URI. */
  const documents = new Map<string, Document>();
  /** The files beside them, by the host's URI, and those of each message with a text, which waits its turn. */
  const beside = new Map<string, BesideFiles>();
  const told = new Map<string, BesideFiles>();
  const filesWith = new WeakMap<Json, BesideFiles>();
  /** The directories of all documents there were, by clangd's URI: its index may still name a file of one. */
  const homes = new Set<string>();
  /** Where the name is from that the next request is about, as clangd answered `ORIGINS`. */
  let origins: Place[] = [];
  /** The changed documents whose diagnostics are not asked for yet. */
  const unchecked = new Set<string>();
  let arrived = () => {};

  const path = (uri: string) => `/${uri.slice(HOST.length).replace(/\.\w+$/, "")}/${main}`;
  const toServer = (uri: string) => (uri.startsWith(HOST) ? `file://${path(uri)}` : uri);
  const toHost = (uri: string) => {
    const own = documents.get(uri);
    if (own) return own.uri;
    for (const [server, document] of documents)
      for (const { name } of beside.get(document.uri) ?? [])
        if (uri === `${directoryOf(server)}/${encoded(name)}`)
          return `${directoryOf(document.uri)}/${encoded(name)}`;
    return OUTSIDE;
  };
  /** Whether clangd's URI `uri` is of another document than `own`, or of a file beside another. */
  const isForeign = (uri: string, own: string) => {
    if (uri.startsWith(`${directoryOf(own)}/`)) return false;
    return [...homes].some((home) => uri.startsWith(`${home}/`));
  };
  const documentOf = (message: Json) =>
    (message["params"] as { textDocument?: { uri: string } & Partial<Document> } | undefined)
      ?.textDocument;
  const post = (message: Json) => host.post(JSON.stringify({ jsonrpc: "2.0", ...message }));

  host.listen((text) => {
    const message = JSON.parse(text) as Json;
    if (message["method"] === "exit") return close();
    if (message["method"] === "playground/documentContext") {
      const about = message["params"] as { textDocument: { uri: string }; files: BesideFiles };
      told.set(about.textDocument.uri, others(about.files, main));
      return;
    }
    if (staysHere(message, post)) return;
    if (message["method"] === "$/cancelRequest") {
      const { id } = message["params"] as { id: unknown };
      const at = queue.findIndex((m) => m["id"] === id);
      if (at < 0) return;
      queue.splice(at, 1);
      return post({ id, error: { code: CANCELLED, message: "cancelled" } });
    }
    // What is told of a document holds until it closes.
    if (message["method"] === "textDocument/didClose") told.delete(documentOf(message)?.uri ?? "");
    filesWith.set(message, told.get(documentOf(message)?.uri ?? "") ?? []);
    queue.push(message);
    arrived();
  });

  /** Waits for a message; for `ms` at most, if given. */
  const wait = (ms?: number) =>
    new Promise<void>((resolve) => {
      arrived = resolve;
      if (ms !== undefined) setTimeout(resolve, ms);
    });

  /** A message for clangd that has it check a document: with a new text, or the one it has. */
  const check = (uri: string, contentChanges: { text: string }[] = []): Json => {
    unchecked.delete(uri);
    const version = documents.get(uri)?.version;
    return {
      jsonrpc: "2.0",
      method: "textDocument/didChange",
      params: { textDocument: { uri, version }, contentChanges, wantDiagnostics: true },
    };
  };

  /** The next message as it came, or the question for diagnostics. */
  const take = async (): Promise<Json> => {
    // What the host sent while clangd was at work arrives first.
    await new Promise((resolve) => setTimeout(resolve));
    while (queue.length === 0) {
      const [uri] = unchecked;
      await wait(uri === undefined ? undefined : PAUSE_MS);
      if (queue.length > 0 || uri === undefined) continue;
      return check(uri);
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
      started = {
        ...message,
        params: { ...params, capabilities, rootUri: null, workspaceFolders: null },
      };
      ready.push(started);
      return;
    }
    const about = documentOf(message);
    const changed = renameUris(message, toServer);
    const uri = about && toServer(about.uri);
    const before = uri === undefined ? undefined : documents.get(uri);
    if (method === "textDocument/didClose" && uri !== undefined) {
      const emptied = check(uri, [{ text: "" }]);
      documents.delete(uri);
      beside.delete(about?.uri ?? "");
      place(directoryOf(path(about?.uri ?? "")), []);
      if (before?.open) ready.push(emptied, changed);
      return;
    }
    const params = changed["params"] as Json;
    const isChange = method === "textDocument/didChange" && about?.uri.startsWith(HOST);
    const text = isChange
      ? (params["contentChanges"] as { text: string }[]).at(-1)?.text
      : about?.text;
    if (!about || uri === undefined || text === undefined) {
      if (before?.refused) {
        if (message["id"] !== undefined) post({ id: message["id"], result: null });
        return;
      }
      const isNew = before && !before.open;
      if (isNew) open(before);
      const asked = ORIGINS[String(method)];
      if (asked) {
        origins = [];
        // One that a new clangd has not got yet is not in its index.
        const due = [...unchecked].filter((uri) => documents.get(uri)?.open);
        if (method === RENAME) ready.push(...due.map((uri) => check(uri)));
        const { textDocument, position } = changed["params"] as Json;
        for (const method of asked)
          ready.push({ jsonrpc: "2.0", id: method, method, params: { textDocument, position } });
      }
      // Opening a document checks it.
      if (!isNew || method !== "textDocument/didChange") ready.push(changed);
      return;
    }
    if (isChange) unchecked.add(uri);
    // A module that does not load is clangd's to report where the text imports it; the next
    // change tries again.
    const imported = await modules(text).catch((error: unknown) => {
      console.warn(error);
      return [];
    });
    const document: Document = {
      uri: about.uri,
      languageId: about.languageId ?? before?.languageId ?? "",
      version: about.version ?? 0,
      text,
      modules: imported,
      open: true,
      checked: before?.checked,
    };
    documents.set(uri, document);
    homes.add(directoryOf(uri));
    const files = filesWith.get(message) ?? [];
    beside.set(about.uri, files);
    const moved = place(directoryOf(path(about.uri)), files);
    // Else clangd takes a header that was missing for one that stays so, and is silent about a text it knows.
    if (moved || before?.text === text) params["forceRebuild"] = true;
    if (!isChange || !before?.open) return open(document);
    params["wantDiagnostics"] = false;
    if (before.modules.join() !== imported.join()) ready.push(commandFor(document));
    ready.push(changed);
  };

  const commandFor = ({ uri, modules }: Document) => {
    const file = path(uri);
    opened(file);
    const entry = { workingDirectory: "/", compilationCommand: command(file, modules) };
    return {
      jsonrpc: "2.0",
      method: "workspace/didChangeConfiguration",
      params: { settings: { compilationDatabaseChanges: { [file]: entry } } },
    };
  };
  const open = (document: Document) => {
    document.open = true;
    const { languageId, version, text } = document;
    const textDocument = { uri: toServer(document.uri), languageId, version, text };
    ready.push(commandFor(document), {
      jsonrpc: "2.0",
      method: "textDocument/didOpen",
      params: { textDocument },
    });
  };

  /** Leaves the edits of a rename in other documents out, and adds those in the files beside the code that the name is from. */
  const renamed = (rename: Json, edit: WorkspaceEdit) => {
    const { textDocument, newName: newText } = rename["params"] as Json & { textDocument: Place };
    const { uri: own } = textDocument;
    const changes = Object.entries(edit.changes ?? {}).filter(([uri]) => !isForeign(uri, own));
    for (const { uri, range } of origins)
      if (uri !== own && toHost(uri) !== OUTSIDE) changes.push([uri, [{ range, newText }]]);
    edit.changes = Object.fromEntries(changes);
  };

  /** The places that clangd answered `asked` with, but those in other documents. */
  const placed = (asked: Json, places: Partial<Place>[]) => {
    const own = documentOf(asked)?.uri ?? "";
    const kept = places.filter(({ uri }) => uri === undefined || !isForeign(uri, own));
    const isGone = kept.length === 0 && places.length > 0 && asked["method"] === DEFINITION;
    return isGone ? origins.slice(0, 1) : kept;
  };

  /** clangd has done its last message to the end. */
  const done = () => {
    const uri = current && documentOf(current)?.uri;
    const document = uri === undefined ? undefined : documents.get(uri);
    const { wantDiagnostics = true } = (current?.["params"] ?? {}) as { wantDiagnostics?: boolean };
    if (document && current?.["id"] === undefined && wantDiagnostics)
      document.checked = document.text;
    current = undefined;
  };

  return {
    next: async () => {
      done();
      while (ready.length === 0) await prepare(await take());
      current = ready.shift();
      return JSON.stringify(current);
    },
    restart: (why) => {
      const lost = [...(current ? [current] : []), ...ready];
      const uri = lost.map((message) => documentOf(message)?.uri).find((uri) => uri !== undefined);
      const document = documents.get(uri ?? "");
      if (!started || uri === undefined || !document) return false;
      for (const { id, method } of lost)
        if (id !== undefined && method && !isOwn(id)) post({ id, result: null });
      for (const each of documents.values()) each.open = false;
      document.refused = true;
      // The checks of the others that were to come are lost with it.
      for (const message of lost) {
        const due = documentOf(message)?.uri;
        if (due !== undefined && message["method"] === "textDocument/didChange") unchecked.add(due);
      }
      unchecked.delete(uri);
      const { version, text, checked } = document;
      post({
        method: "textDocument/publishDiagnostics",
        params: { uri: document.uri, version, diagnostics: [stopped(why, text, checked)] },
      });
      current = undefined;
      const initialized = { jsonrpc: "2.0", method: "initialized", params: {} };
      ready.splice(0, ready.length, { ...started, id: AGAIN }, initialized);
      return true;
    },
    answer: (sent) => {
      const message = JSON.parse(sent.replace(NONNULL, "$1")) as Json;
      if (message["id"] === AGAIN) return;
      if (isOwn(message["id"])) {
        const own = (current && documentOf(current)?.uri) ?? "";
        const result = message["result"] as Place[] | { range: Range } | null | undefined;
        if (Array.isArray(result))
          origins.push(...result.filter(({ uri }) => !isForeign(uri, own)));
        else if (result) origins.push({ range: result.range, uri: own });
        return;
      }
      if (current && message["id"] !== undefined && message["id"] === current["id"]) {
        const { method } = current;
        const { result } = message;
        if (Array.isArray(result)) message["result"] = placed(current, result as Partial<Place>[]);
        else if (method === RENAME && result) renamed(current, result as WorkspaceEdit);
      }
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
        host.post(JSON.stringify(renameUris(message, toHost)));
    },
  };
}
