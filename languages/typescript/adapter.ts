/**
 * Between the host and TypeScript's own language server (`tsc --lsp`, ./process.ts): LSP
 * passes through, and the worker adds only what a playground's host needs.
 *
 * - **Documents.** The host's `playground:///<id>/<name>.ts` is `file:///<id>/<name>.ts` for the
 *   server, under the in-memory `/tsconfig.json`, so every document is checked with its
 *   options. LSP's URI fields are rewritten both ways; a place outside the documents (a
 *   library's declarations) reaches the host as `playground://outside/`, as the framework's
 *   bridges do (its D99).
 * - **Files beside the code** are open documents of the server too, in the document's directory; a
 *   place in one has the document's URI with its name (the framework's docs/protocol.md §4.2). An error in
 *   one is told where the code imports it, as what else keeps it from running (`unsaid`).
 * - **Diagnostics.** The server offers them to pull (`textDocument/diagnostic`, with
 *   dependencies between files); the host takes them pushed. After each open and change the
 *   worker pulls every open document's diagnostics, the changed one first, since a change to
 *   one document can change another's, and publishes each answer unless a document changed
 *   meanwhile. The server sends no `workspace/diagnostic/refresh` for this.
 * - **Rename.** A new name that is none (`class`, `a b`) gets no edit: the server would put in any text.
 * - **Settings.** The editor shows TypeScript's inlay hints with the preferences VS Code's
 *   users set most (`PREFERENCES`), sent at `initialized` and answered to
 *   `workspace/configuration`.
 * - **The server's own requests** (registrations, progress, refreshes) are answered here, with
 *   nothing; its notifications (logs, progress) stay here. Only `workspace/applyEdit` goes to
 *   the host, which applies an edit of the reader's document only (the framework's
 *   docs/protocol.md §4.1.1).
 */
import { applyChanges, type Position, renameUris } from "@paidia/protocol";
import type { Diagnostic, Endpoint, TextDocument } from "@paidia/worker";
import { inFile } from "../beside.ts";
import { importing } from "../javascript/files.ts";
import { isName } from "../javascript/names.ts";
import { staysHere } from "../native-server.ts";
import { withHint } from "./hint.ts";

const HOST = "playground:///";
const SERVER = "file:///";
const OUTSIDE = "playground://outside/";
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

/** The files that TypeScript reads, and what LSP calls their languages. */
const LANGUAGE: Record<string, string> = {
  ts: "typescript",
  mts: "typescript",
  js: "javascript",
  mjs: "javascript",
  json: "json",
};
const languageOf = (name: string) => LANGUAGE[/\.(\w+)$/.exec(name)?.[1] ?? ""];

interface File {
  name: string;
  text: string;
}

/** What the host tells of a document before its text. */
interface Told {
  textDocument: { uri: string };
  firstLine: number;
  codeStart: number;
  afterLength: number;
  files: File[];
}

interface Document {
  uri: string;
  version: number;
  text: string;
  /** The files beside it that the server has open, by the server's URI. */
  files: Map<string, File>;
}

const encoded = (name: string) => name.split("/").map(encodeURIComponent).join("/");

const toServer = (uri: string) => (uri.startsWith(HOST) ? SERVER + uri.slice(HOST.length) : uri);

/** The name at a place, or an empty text. */
const nameAt = (text: string, { line, character }: Position): string => {
  const words = (text.split("\n")[line] ?? "").matchAll(/#?[$\p{ID_Continue}]+/gu);
  for (const { 0: word, index } of words)
    if (index <= character && character <= index + word.length) return word;
  return "";
};

/** What the worker says beside the server. */
export interface Added {
  /** What the site has to import, for the error of a module that is not there. */
  available: string;
  /** What keeps the files of a document from running and the server does not say. */
  unsaid(document: TextDocument): Promise<Diagnostic[]>;
}

/** Connects `host` (the page, through the frame) and `server` until the worker ends. */
export function adapt(host: Endpoint, server: Endpoint, { available, unsaid }: Added): void {
  /** The open documents by the server's URI. */
  const documents = new Map<string, Document>();
  const told = new Map<string, Told>();
  const own = new Map<string, (message: Json) => void>();
  let next = 0;
  /** Counts the opens and changes: an answer to a pull from before the last one is dropped. */
  let edits = 0;

  /** The document that has the file at the server's `uri` beside it, as the host names that file. */
  const beside = (uri: string) => {
    for (const { uri: own, files } of documents.values()) {
      const file = files.get(uri);
      if (file) return own.replace(/[^/]*$/, () => encoded(file.name));
    }
    return undefined;
  };
  const toHost = (uri: string) =>
    documents.get(uri)?.uri ??
    beside(uri) ??
    (uri.startsWith(HOST) || uri.startsWith(OUTSIDE) ? uri : OUTSIDE);
  const sendServer = (message: Json) => server.post(JSON.stringify(message));
  const sendHost = (message: Json) => host.post(JSON.stringify(message));
  const ask = (method: string, params: unknown, then: (message: Json) => void) => {
    const id = `${OWN}${next++}`;
    own.set(id, then);
    sendServer({ jsonrpc: "2.0", id, method, params });
  };

  const notify = (method: string, params: Json) => sendServer({ jsonrpc: "2.0", method, params });

  /** Opens the files beside a document, and closes those that are gone. */
  const place = (serverUri: string, document: Document) => {
    const directory = serverUri.slice(0, serverUri.lastIndexOf("/") + 1);
    const now = new Map(
      (told.get(document.uri)?.files ?? [])
        .filter(({ name }) => languageOf(name) !== undefined)
        .map((file) => [`${directory}${encoded(file.name)}`, file] as const),
    );
    now.delete(serverUri);
    for (const uri of document.files.keys())
      if (!now.has(uri)) notify("textDocument/didClose", { textDocument: { uri } });
    for (const [uri, { name, text }] of now) {
      const known = document.files.get(uri);
      if (known === undefined)
        notify("textDocument/didOpen", {
          textDocument: { uri, languageId: languageOf(name), version: 1, text },
        });
      else if (known.text !== text)
        notify("textDocument/didChange", {
          // The server asks for a version that grows, and no more.
          textDocument: { uri, version: edits + 2 },
          contentChanges: [{ text }],
        });
    }
    document.files = now;
  };

  /** Asks for what is wrong in the text at the server's `uri`. */
  const pull = (uri: string) =>
    new Promise<Diagnostic[] | undefined>((resolve) => {
      ask("textDocument/diagnostic", { textDocument: { uri } }, (answer) => {
        const result = answer["result"] as { kind?: string; items?: Diagnostic[] } | undefined;
        resolve(result?.kind === "full" ? (result.items ?? []) : undefined);
      });
    });

  /** What is wrong in the files of a document, each told where the document imports it. */
  const inFiles = async (document: TextDocument, files: Document["files"]) => {
    const found = await Promise.all(
      [...files].map(async ([at, { name }]) => {
        const wrong = name.endsWith(".json") ? [] : ((await pull(at)) ?? []);
        const mistakes = wrong
          .filter(({ severity }) => severity === 1)
          .map(({ range, message }) => ({ line: range.start.line + 1, message }));
        return mistakes.length === 0
          ? []
          : [inFile(document, name, importing(name), mistakes, "ts")];
      }),
    );
    return found.flat();
  };

  /** Pulls a document's diagnostics and publishes them, if no document changed meanwhile. */
  const diagnose = (serverUri: string) => {
    const asked = documents.get(serverUri);
    if (asked === undefined) return;
    const at = edits;
    const { uri, text, version } = asked;
    const { firstLine = 0, codeStart = 0, afterLength = 0, files = [] } = told.get(uri) ?? {};
    const codeEnd = text.length - afterLength;
    const document: TextDocument = {
      ...{ uri, languageId: "typescript", version, text, files },
      ...{ firstLine, codeStart, codeEnd },
    };
    const rest = unsaid(document).catch((error: unknown) => {
      console.warn(error);
      return [];
    });
    Promise.all([pull(serverUri), inFiles(document, asked.files), rest]).then((found) => {
      const [own, more, others] = found;
      if (at !== edits || documents.get(serverUri) !== asked || own === undefined) return;
      const hinted = own.map((d) => withHint(d, available, files));
      sendHost({
        jsonrpc: "2.0",
        method: "textDocument/publishDiagnostics",
        params: renameUris(
          { uri: serverUri, version: asked.version, diagnostics: [...hinted, ...more, ...others] },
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
      // The worker asks for the diagnostics (`pull`), and hands on the other places that they name.
      const { textDocument, ...others } = (params["capabilities"] ?? {}) as { textDocument?: Json };
      sendServer({
        ...message,
        params: {
          ...params,
          capabilities: {
            ...others,
            textDocument: { ...textDocument, diagnostic: { relatedInformation: true } },
          },
          rootUri: SERVER,
          workspaceFolders: [{ uri: SERVER, name: "playground" }],
        },
      });
      return;
    }
    if (method === "playground/documentContext" && params) {
      const about = params as unknown as Told;
      told.set(about.textDocument.uri, about);
      return;
    }
    if (staysHere(message, sendHost)) return;
    if (method === "textDocument/didOpen" || method === "textDocument/didChange") {
      const { uri, version, text } = (params as { textDocument: Document }).textDocument;
      const serverUri = toServer(uri);
      const known = documents.get(serverUri);
      const changes = (params?.["contentChanges"] ?? []) as Parameters<typeof applyChanges>[1];
      const document = {
        ...{ uri, version, files: known?.files ?? new Map() },
        text: text ?? applyChanges(known?.text ?? "", changes),
      };
      documents.set(serverUri, document);
      edits++;
      // Before the text that may use them.
      place(serverUri, document);
      sendServer(renameUris(message, toServer));
      diagnose(serverUri);
      for (const uri of documents.keys()) if (uri !== serverUri) diagnose(uri);
      return;
    }
    if (method === "textDocument/didClose") {
      const document = params?.["textDocument"] as { uri: string };
      const closed = documents.get(toServer(document.uri));
      told.delete(document.uri);
      if (closed) place(toServer(document.uri), closed);
      sendServer(renameUris(message, toServer));
      documents.delete(toServer(document.uri));
      return;
    }
    if (method === "textDocument/rename") {
      const { textDocument, position, newName } = params as {
        textDocument: { uri: string };
        position: Position;
        newName: string;
      };
      const text = documents.get(toServer(textDocument.uri))?.text ?? "";
      if (!isName(newName, nameAt(text, position))) {
        sendHost({ jsonrpc: "2.0", id: message["id"], result: null });
        return;
      }
    }
    sendServer(renameUris(message, toServer));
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
      } else sendHost(renameUris(message, toHost));
      return;
    }
    if (id === undefined) return; // The server's notifications: logs and progress.
    if (method === "workspace/applyEdit") {
      sendHost(renameUris(message, toHost));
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
