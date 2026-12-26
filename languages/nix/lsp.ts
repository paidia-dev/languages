/**
 * The language worker of the Nix package: nil answers the editor (diagnostics, hover, completion,
 * definitions, references, rename, code actions), nixfmt formats. nil sees the document
 * alone: neither what `import` reads nor a value. The names of nixpkgs' `lib` and their documentation
 * come from a list (names.ts), which loads when a text first names `lib`. An evaluation is the run worker's (run.ts).
 */
import { offsetAt } from "@paidia/protocol";
import {
  type CompletionItem,
  type Diagnostic,
  type Requests,
  type Server,
  serve,
  type TextDocument,
} from "@paidia/worker";
import { type Answer, withoutNulls } from "../answers.ts";
import { completion, hover, mentions, type Names } from "./names.ts";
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

  let loading: Promise<Names> | undefined;
  /** The names of `lib` for a text that names it; none where they do not load, which the next request tries again. */
  const library = async (text: string): Promise<Names> => {
    if (!mentions(text)) return {};
    loading ??= fetch("library-names.json").then((r) => r.json() as Promise<Names>);
    return loading.catch((error) => {
      loading = undefined;
      console.warn(error);
      return {};
    });
  };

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
      "textDocument/hover": async (params, _, { text }) => {
        // nil follows a name alone to what binds it, or to each `with` that it can come from.
        const places = [passed("textDocument/definition")(params) ?? []].flat();
        const withs = places
          .map((place) => ("range" in place ? offsetAt(text, place.range.start) : -1))
          .filter((at) => at >= 0 && /^with\b/.test(text.slice(at)));
        const value = hover(await library(text), text, offsetAt(text, params.position), withs);
        return linked(
          value === null
            ? passed("textDocument/hover")(params)
            : { contents: { kind: "markdown" as const, value } },
        );
      },
      "textDocument/completion": async (params, _, { text }) => {
        const answer = passed("textDocument/completion")(params);
        const found: CompletionItem[] = Array.isArray(answer) ? answer : (answer?.items ?? []);
        const known = new Set(found.map(({ label }) => label));
        const names = completion(await library(text), text, offsetAt(text, params.position));
        return linked([...found, ...names.filter(({ label }) => !known.has(label))]);
      },
      "textDocument/formatting": formatting,
    },
  };
}

serve(start());
