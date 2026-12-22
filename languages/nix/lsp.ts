/**
 * The language worker of the Nix package: nil answers the editor (diagnostics, hover, completion,
 * definitions, references, rename, symbols, code actions), nixfmt formats. nil sees the document
 * alone: neither what `import` reads nor a value. An evaluation is the run worker's (run.ts).
 */
import { type Diagnostic, type Document, serve } from "@paidia/worker";
import { loadNil, loadNixfmt } from "./server.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** nil's requests that a page's editor has a use for. */
const REQUESTS = [
  "textDocument/definition",
  "textDocument/references",
  "textDocument/documentHighlight",
  "textDocument/prepareRename",
  "textDocument/rename",
  "textDocument/documentSymbol",
  "textDocument/codeAction",
  "textDocument/inlayHint",
  "textDocument/selectionRange",
];

/** The documentation of the builtins links to pages of Nix's manual, without the manual's address. */
function linked(answer: unknown): unknown {
  return JSON.parse(
    JSON.stringify(answer).replace(
      /@docroot@\/([\w./-]*)\.md/g,
      "https://nix.dev/manual/nix/latest/$1.html",
    ),
  );
}

async function start(): Promise<void> {
  const [config, ask, format] = await Promise.all([
    fetch("config.json").then((r) => r.json() as Promise<{ version: string }>),
    loadNil(),
    loadNixfmt(),
  ]);
  const texts = new Map<string, string>();
  // The editor colours by the grammar, and finds links itself.
  const {
    semanticTokensProvider: _colours,
    documentLinkProvider: _links,
    textDocumentSync: _sync,
    ...capabilities
  } = ask<Record<string, unknown>>("initialize", { capabilities: {} });

  const formatting = (params: unknown) => {
    const text = texts.get((params as { textDocument: { uri: string } }).textDocument.uri);
    const newText = text === undefined ? undefined : format(text);
    if (text === undefined || newText === undefined || newText === text) return [];
    const lines = text.split("\n");
    const end = { line: lines.length - 1, character: (lines.at(-1) ?? "").length };
    return [{ range: { start: { line: 0, character: 0 }, end }, newText }];
  };

  serve({
    name: "nil",
    version: config.version,
    capabilities,
    diagnose: ({ uri, text }: Document) => {
      texts.set(uri, text);
      const found = ask<Diagnostic[]>("document", { uri, text });
      return found.map((diagnostic) => ({ ...diagnostic, source: "nil" }));
    },
    requests: {
      ...Object.fromEntries(
        REQUESTS.map((method) => [method, (params: unknown) => ask(method, params)]),
      ),
      "textDocument/hover": (params) => linked(ask("textDocument/hover", params)),
      "textDocument/completion": (params) => linked(ask("textDocument/completion", params)),
      "textDocument/formatting": formatting,
    },
  });
}

world.starting(start());
