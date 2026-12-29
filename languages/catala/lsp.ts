/**
 * The editor's worker of the Catala package: catala-lsp, Catala's own language server, behind the host's
 * messages. It answers a message before the call that gives it returns.
 *
 * Each document is a file of one project that lives in memory. The files of Catala's standard library
 * are the server's too: the page asks for the text of one when a definition lies there.
 */
import type { Range } from "@paidia/protocol";
import {
  type CompletionItem,
  type Diagnostic,
  type Position,
  type Requests,
  serve,
  type Server,
  type TextDocument,
} from "@paidia/worker";
import { type Answer, withoutNulls } from "../answers.ts";
import { CONTENT, libraryPath, libraryUri } from "../library-text.ts";
import { type Catala, catala, parts } from "./engine.ts";

interface Message {
  id?: number | string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { message: string };
}

const PROJECT = "/page/";
const LIBRARY = `${PROJECT}_build/libcatala/`;

type Offered = Omit<CompletionItem, "documentation"> & {
  documentation?: { kind: "markdown"; value: string };
};

/** A document that the server has open. */
interface Open {
  uri: string;
  text: string;
  version: number;
  diagnostics: Diagnostic[];
}

class LanguageServer {
  readonly #server: Catala["languageServer"];
  readonly #open = new Map<string, Open>();
  #said: Message[] = [];
  #id = 0;

  constructor(server: Catala["languageServer"]) {
    this.#server = server;
    server.start((text) => this.#said.push(JSON.parse(text.slice(text.indexOf("\r\n\r\n")))));
    this.request("initialize", {
      processId: null,
      rootUri: null,
      capabilities: { textDocument: { hover: { contentFormat: ["markdown"] } } },
    });
    this.#send({ method: "initialized", params: {} });
  }

  /** What the server says to a message. Its own questions get no value, as from an editor without settings. */
  #send(message: Message): Message[] {
    const text = JSON.stringify({ jsonrpc: "2.0", ...message });
    this.#said = [];
    this.#server.give(`Content-Length: ${new TextEncoder().encode(text).length}\r\n\r\n${text}`);
    const said = this.#said;
    for (const { id, method } of [...said])
      if (method !== undefined && id !== undefined)
        said.push(
          ...this.#send({ id, result: method === "workspace/configuration" ? [null] : null }),
        );
    return said;
  }

  request(method: string, params: unknown): unknown {
    const id = ++this.#id;
    const answer = this.#send({ id, method, params }).find((m) => m.id === id && !m.method);
    if (answer?.error) throw new Error(answer.error.message);
    return answer?.result ?? null;
  }

  /** The document as the server has it, checked, with the text it has now. */
  document({ uri, text }: TextDocument): Open {
    let file = this.#open.get(uri);
    if (file?.text === text) return file;
    let said: Message[];
    if (file) {
      Object.assign(file, { text, version: file.version + 1 });
      said = this.#send({
        method: "textDocument/didChange",
        params: {
          textDocument: { uri: file.uri, version: file.version },
          contentChanges: [{ text }],
        },
      });
    } else {
      const path = `${PROJECT}${this.#open.size + 1}.catala_en`;
      file = { uri: `file://${path}`, text, version: 1, diagnostics: [] };
      this.#open.set(uri, file);
      // It reads a document that opens from its file.
      this.#server.write(path, text);
      said = this.#send({
        method: "textDocument/didOpen",
        params: { textDocument: { uri: file.uri, languageId: "catala", version: 1, text } },
      });
    }
    file.diagnostics = said
      .filter((m) => m.method === "textDocument/publishDiagnostics")
      .map((m) => m.params as { uri: string; diagnostics: Diagnostic[] })
      .filter((p) => p.uri === file.uri)
      .flatMap((p) => p.diagnostics);
    return file;
  }

  about<T>(document: TextDocument, method: string, params: object): T {
    const { uri } = this.document(document);
    return this.request(method, { ...params, textDocument: { uri } }) as T;
  }

  read = (path: string): string | null => this.#server.read(LIBRARY + path);
}

/** Its Markdown, with the package's name for the grammar of its code. */
const markdown = (text: string) => text.replace(/^```catala_\w+$/gm, "```catala");

function handlers(server: LanguageServer): Server {
  /** A place as the page knows it: in the document, or in the standard library. */
  const place = (uri: string, document: TextDocument): string | undefined =>
    uri === server.document(document).uri
      ? document.uri
      : libraryUri(uri.replace(/^file:\/\//, ""), LIBRARY);
  /** A question about places, answered with places, each once: a structure's own is its definition's too. */
  const places =
    <M extends "textDocument/definition" | "textDocument/references">(method: M) =>
    (params: object, _: AbortSignal, document: TextDocument) => {
      const found = server.about<{ uri: string; range: Range }[] | null>(document, method, params);
      const known = new Map(
        (found ?? []).flatMap(({ uri, range }) => {
          const at = place(uri, document);
          return at ? [[JSON.stringify([at, range]), { uri: at, range }]] : [];
        }),
      );
      return [...known.values()] as Answer<M>;
    };
  const requests: Requests = {
    "textDocument/definition": places("textDocument/definition"),
    "textDocument/references": places("textDocument/references"),
    "textDocument/rename": (params, _, document) => {
      const edit = server.about<{ changes?: Record<string, never[]> } | null>(
        document,
        "textDocument/rename",
        params,
      );
      const edits = edit?.changes?.[server.document(document).uri];
      return edits ? { changes: { [document.uri]: edits } } : null;
    },
    [CONTENT]: ({ uri }) => {
      const path = libraryPath(uri);
      const text = path === undefined ? null : server.read(path);
      return text === null ? null : { text };
    },
  };
  return {
    name: "catala-lsp",
    capabilities: { workspace: { textDocumentContent: { schemes: ["playground"] } } },
    diagnose: (document) =>
      server.document(document).diagnostics.map((d) => {
        const { message, places } = parts(d.message, d.range, document.text);
        const relatedInformation = places.flatMap(({ file, range, words }) => {
          const uri = place(`file://${file}`, document);
          return uri ? [{ location: { uri, range }, message: words }] : [];
        });
        return { ...d, source: "catala", message, relatedInformation };
      }),
    hover: (document, position: Position) => {
      const found = server.about<{ contents: { value: string } } | null>(
        document,
        "textDocument/hover",
        { position },
      );
      return found ? markdown(found.contents.value) : null;
    },
    completion: (document, position) =>
      withoutNulls(
        (
          server.about<Offered[] | null>(document, "textDocument/completion", { position }) ?? []
        ).flatMap((item) => {
          // It offers each sign of the language too.
          if (!/^\w/.test(item.label)) return [];
          const { documentation: about } = item;
          return about
            ? [{ ...item, documentation: { ...about, value: markdown(about.value) } }]
            : [item];
        }),
      ),
    requests,
  };
}

serve(catala().then(({ languageServer }) => handlers(new LanguageServer(languageServer))));
