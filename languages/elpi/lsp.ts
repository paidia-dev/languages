/**
 * The editor's worker of the Elpi package: Elpi's own language server (./server.ts) behind the
 * host's messages, for the problems, the hover, the definitions, the uses of a name and its
 * colours. The server has no completion: that comes from the documentation of Elpi's builtins
 * (builtins.json) and from the names of the text (./names.ts).
 *
 * Nothing of the program runs here.
 *
 * Each document is a file `main.elpi` in a directory of its own, so that what one playground
 * accumulates is never another's. The host gives the files beside the code to the outputs only:
 * a program that accumulates one is not checked here beyond its syntax, and says so.
 */
import type { Position, Range } from "@paidia/protocol";
import { type CompletionItem, type Diagnostic, type Document, serve } from "@paidia/worker";
import { Text } from "../text.ts";
import { KEYWORDS, type Name, namesOf, variablesAt } from "./names.ts";
import { placed } from "./program.ts";
import { type Message, Server, Stopped } from "./server.ts";

const scope = globalThis as unknown as {
  playground: { starting(promise: Promise<unknown>): void };
  fetch(path: string): Promise<Response>;
};

type Builtin = [name: string, kind: string, declaration: string, documentation: string];

const server = new Server();
/** Ends when the server that is loading has loaded. */
let loading: Promise<unknown> = Promise.resolve();

/** A document the server has open. */
interface Open {
  /** Its name in the server. */
  uri: string;
  text: string;
  version: number;
  diagnostics: Diagnostic[];
}

/**
 * The most documents the server has open: each takes some 3 MB. The host tells of a document's
 * end, but `serve` keeps that to itself.
 */
const MAX_OPEN = 8;

/** Those the server has open, the one asked about last at the end. */
const open = new Map<string, Open>();
/** The texts that ended the server: they are not given to it again. */
const fatal = new Map<string, string>();
let count = 0;

const START: Position = { line: 0, character: 0 };

/**
 * What `ask` gets from the server about a document in its present text; undefined when the server
 * stopped at it. The server is then loaded anew, and the document not given to it again before
 * it changes.
 */
async function about<T>(document: Document, ask: (file: Open) => T): Promise<T | undefined> {
  await loading;
  if (fatal.get(document.uri) === document.text) return undefined;
  try {
    return ask(current(document));
  } catch (error) {
    if (!(error instanceof Stopped)) throw error;
    fatal.set(document.uri, document.text);
    open.clear();
    loading = server.start();
    await loading;
    return undefined;
  }
}

/** The document in the server, checked, with the text it has now. */
function current({ uri, text }: Document): Open {
  let file = open.get(uri);
  if (file) {
    open.delete(uri);
    open.set(uri, file);
    if (file.text === text) return file;
    file.text = text;
    file.version++;
    server.notify("textDocument/didChange", {
      textDocument: { uri: file.uri, version: file.version },
      contentChanges: [{ text }],
    });
  } else {
    for (const [oldest, { uri }] of open) {
      if (open.size < MAX_OPEN) break;
      server.notify("textDocument/didClose", { textDocument: { uri } });
      open.delete(oldest);
    }
    file = { uri: `file:///${++count}/main.elpi`, text, version: 1, diagnostics: [] };
    server.notify("textDocument/didOpen", {
      textDocument: { uri: file.uri, languageId: "elpi", version: 1, text },
    });
  }
  // A request checks the text first.
  const { notifications } = server.request("textDocument/hover", at(file, START));
  file.diagnostics = published(notifications, file.uri);
  open.set(uri, file);
  return file;
}

const at = (file: Open, position: Position) => ({ textDocument: { uri: file.uri }, position });

function published(messages: readonly Message[], uri: string): Diagnostic[] {
  const all = messages
    .filter((m) => m.method === "textDocument/publishDiagnostics")
    .map((m) => m.params as { uri: string; diagnostics: Diagnostic[] });
  return all.filter((p) => p.uri === uri).at(-1)?.diagnostics ?? [];
}

const STOPPED: Diagnostic = {
  range: { start: START, end: START },
  severity: 3,
  source: "elpi",
  message: "Elpi's language server stopped at this program: it is not checked as you type.",
};

/** What it says when a check broke off: in the JavaScript variant a text that fills the stack. */
const BROKEN = /^internal error: /;
/** A file it does not find; the host gives this worker none. */
const MISSING = /^Parser: File (\S+) not found in:/;

async function diagnose(document: Document): Promise<Diagnostic[]> {
  const file = await about(document, (f) => f);
  if (!file || file.diagnostics.some((d) => BROKEN.test(d.message))) return [STOPPED];
  const incomplete = file.diagnostics.some((d) => MISSING.test(d.message));
  return file.diagnostics.flatMap((d) => {
    const missing = MISSING.exec(d.message)?.[1];
    if (missing)
      return {
        ...d,
        severity: 3,
        message: `${missing} is read when the program runs: until then only the syntax is checked.`,
      };
    // Without that file, what is said of names and types may be wrong.
    if (incomplete && !d.message.startsWith("Parser: ")) return [];
    const path = `/${file.uri.split("/").slice(3).join("/")}`;
    // The part of Elpi that says it comes first.
    const message = d.message.replace(/^[A-Z]\w+: /, "");
    return { ...d, message: placed(message, path, d.range.start.line + 1) };
  });
}

/** The fence of its hover names a grammar of its editor's extension. */
const FENCE = /^```elpi-hover$/gm;

async function hover(document: Document, position: Position): Promise<string | null> {
  const found = await about(
    document,
    (file) => server.request("textDocument/hover", at(file, position)).result,
  );
  const value = (found as { contents?: { value?: string } } | null | undefined)?.contents?.value;
  return value ? value.replace(FENCE, "```elpi") : null;
}

/** LSP's numbers for the kinds of names. */
const KINDS: Record<string, number> = {
  pred: 3,
  func: 3,
  rule: 3,
  symb: 21,
  type: 21,
  data: 7,
  kind: 7,
  typeabbrev: 7,
  macro: 15,
  variable: 6,
};
const KEYWORD = 14;

const item = ({ name, kind, detail }: Name): CompletionItem => ({
  label: name,
  ...(KINDS[kind] ? { kind: KINDS[kind] } : {}),
  ...(detail ? { detail } : {}),
});

function completion(builtins: Builtin[], { text }: Document, position: Position): CompletionItem[] {
  const own = namesOf(text);
  const names = new Set(own.map((n) => n.name));
  return [
    ...variablesAt(text, new Text(text).offset(position)).map(item),
    ...own.map(item),
    ...builtins
      .filter(([name]) => !names.has(name))
      .map(([name, kind, detail, documentation]) => ({
        ...item({ name, kind, detail }),
        ...(documentation ? { documentation } : {}),
      })),
    ...KEYWORDS.map((label) => ({ label, kind: KEYWORD })),
  ];
}

/** The documents of the host, as it last sent them. */
const latest = new Map<string, Document>();

/** A request the server answers itself, about a place or about the whole document. */
const passed =
  <T>(method: string, answer: (result: T, file: Open, uri: string) => unknown) =>
  async (params: unknown) => {
    const { textDocument, ...rest } = params as { textDocument: { uri: string } };
    const document = latest.get(textDocument.uri);
    if (!document) return null;
    const result = await about(document, (file) => {
      const { result } = server.request(method, { ...rest, textDocument: { uri: file.uri } });
      return result ? answer(result as T, file, document.uri) : null;
    });
    return result ?? null;
  };

async function start() {
  const [{ semanticTokensProvider }, builtins] = await Promise.all([
    server.start(),
    scope.fetch("builtins.json").then((response) => response.json() as Promise<Builtin[]>),
  ]);
  serve({
    name: "elpi-lsp",
    version: "0.1.0",
    capabilities: {
      definitionProvider: true,
      documentHighlightProvider: true,
      semanticTokensProvider,
    },
    diagnose: (document) => {
      latest.set(document.uri, document);
      return diagnose(document);
    },
    hover,
    completion: (document, position) => completion(builtins, document, position),
    requests: {
      // Elpi's own library is no document of the host.
      "textDocument/definition": passed<{ uri: string; range: Range }[]>(
        "textDocument/definition",
        (places, file, uri) =>
          places.filter((p) => p.uri === file.uri).map(({ range }) => ({ uri, range })),
      ),
      "textDocument/documentHighlight": passed("textDocument/documentHighlight", (r) => r),
      "textDocument/semanticTokens/full": passed("textDocument/semanticTokens/full", (r) => r),
    },
  });
}

scope.playground.starting(start());
