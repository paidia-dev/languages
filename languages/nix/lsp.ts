/**
 * The language worker of the Nix package: nil answers the editor (diagnostics, hover, completion,
 * definitions, references, rename, code actions), nixfmt formats. nil sees the document
 * alone: neither what `import` reads nor a value. An evaluation is the run worker's (run.ts).
 */
import {
  type Diagnostic,
  type Requests,
  type Server,
  serve,
  type TextDocument,
} from "@paidia/worker";
import { type Answer, withoutNulls } from "../answers.ts";
import { loadNil, loadNixfmt } from "./server.ts";

/** nil's requests that a page's editor has a use for. */
const REQUESTS = [
  "textDocument/definition",
  "textDocument/references",
  "textDocument/documentHighlight",
  "textDocument/prepareRename",
  "textDocument/rename",
  "textDocument/codeAction",
  "textDocument/inlayHint",
] as const;

/** The documentation of the builtins links to pages of Nix's manual, without the manual's address. */
function linked<T>(answer: T): T {
  return JSON.parse(
    JSON.stringify(answer).replace(
      /@docroot@\/([\w./-]*)\.md/g,
      "https://nix.dev/manual/nix/latest/$1.html",
    ),
  );
}

async function start(): Promise<Server> {
  const [config, ask, format] = await Promise.all([
    fetch("config.json").then((r) => r.json() as Promise<{ version: string }>),
    loadNil(),
    loadNixfmt(),
  ]);
  // The editor colours by the grammar, and finds links itself.
  const {
    semanticTokensProvider: _colours,
    documentLinkProvider: _links,
    selectionRangeProvider: _ranges,
    textDocumentSync: _sync,
    ...capabilities
  } = ask<Record<string, unknown>>("initialize", { capabilities: {} });
  /** nil's answer to a request of the editor's. */
  const passed =
    <M extends keyof Requests>(method: M) =>
    (params: unknown) =>
      withoutNulls(ask<Answer<M>>(method, params));

  const formatting = (_params: unknown, _signal: AbortSignal, { text }: TextDocument) => {
    const newText = format(text);
    if (newText === undefined || newText === text) return [];
    const lines = text.split("\n");
    const end = { line: lines.length - 1, character: (lines.at(-1) ?? "").length };
    return [{ range: { start: { line: 0, character: 0 }, end }, newText }];
  };

  return {
    name: "nil",
    version: config.version,
    capabilities,
    diagnose: ({ uri, text }: TextDocument) => {
      const found = ask<Diagnostic[]>("document", { uri, text });
      return found.map((diagnostic) => ({ ...diagnostic, source: "nil" }));
    },
    requests: {
      ...Object.fromEntries(REQUESTS.map((method) => [method, passed(method)])),
      "textDocument/hover": (params) => linked(passed("textDocument/hover")(params)),
      "textDocument/completion": (params) => linked(passed("textDocument/completion")(params)),
      "textDocument/formatting": formatting,
    },
  };
}

serve(start());
