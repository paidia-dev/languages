/**
 * The language worker of the TypeScript package in a browser without JSPI, where TypeScript's
 * own server (./server.ts) cannot wait for its input: TypeScript 7's API (./tsc.ts) over the
 * documents (./workspace.ts), serving diagnostics (syntactic and semantic, checked strictly),
 * completion (the API's language service), hover (./quickinfo.ts) and inlay hints
 * (./inlay.ts), the last two built from the API's checker, which has neither.
 *
 * The program has the declaration files of the newest ECMAScript edition and the run's
 * environment, and those of what the site added (../javascript/declarations.ts), nothing else: no
 * DOM. Every file is a module, so documents never share a scope. A classic worker (a module worker made from a blob: URL does not start in
 * Chromium inside the frame's opaque origin).
 */
import { type CompletionItem, type Document, type Position, serve } from "@paidia/worker";
import { type SiteTypes, siteTypes } from "../javascript/declarations.ts";
import { thereIs } from "../javascript/library.ts";
import { lineStarts, offsetAt, positionAt } from "../javascript/positions.ts";
import { withHint } from "./hint.ts";
import { inlayHints } from "./inlay.ts";
import { quickInfo } from "./quickinfo.ts";
import { type Compiler, startCompiler, toDiagnostic, version } from "./tsc.ts";
import { fileName, Workspace } from "./workspace.ts";

function start(compiler: Compiler, site: SiteTypes) {
  const workspace = new Workspace(compiler);
  const at = (document: Document, position: Position) => {
    const name = workspace.open(document.uri, document.text);
    return { name, offset: offsetAt(document.text, lineStarts(document.text), position) };
  };

  serve({
    name: "typescript",
    version,
    capabilities: {
      completionProvider: { triggerCharacters: [".", '"', "'", "/"] },
      inlayHintProvider: true,
    },
    diagnose: (document) => {
      const name = workspace.open(document.uri, document.text);
      const { program } = workspace.project();
      return [...program.getSyntacticDiagnostics(name), ...program.getSemanticDiagnostics(name)]
        .filter((d) => d.startPosition !== undefined)
        .map(toDiagnostic)
        .map((d) => withHint(d, thereIs(site.available)));
    },
    hover: (document, position) => {
      const { name, offset } = at(document, position);
      return quickInfo(workspace.project().checker, workspace.sourceFile(name), offset);
    },
    completion: (document, position): CompletionItem[] => {
      const { name, offset } = at(document, position);
      const completions = workspace
        .project()
        .languageService.getCompletionsAtPosition(name, offset);
      return (completions?.entries ?? []).map((entry) => ({
        label: entry.name,
        ...(entry.kind === undefined ? {} : { kind: entry.kind }),
        ...(entry.detail === undefined ? {} : { detail: entry.detail }),
      }));
    },
    requests: {
      // The document is the last one `diagnose` saw: the server runs it on every open and change.
      "textDocument/inlayHint": (params) => {
        const { textDocument, range } = params as {
          textDocument: { uri: string };
          range: { start: Position; end: Position };
        };
        const name = fileName(textDocument.uri);
        const text = workspace.text(name);
        if (text === undefined) return [];
        const starts = lineStarts(text);
        const from = offsetAt(text, starts, range.start);
        const to = offsetAt(text, starts, range.end);
        const file = workspace.sourceFile(name);
        return inlayHints(workspace.project().checker, file, from, to).map((hint) => ({
          position: positionAt(starts, hint.offset),
          label: hint.label,
          ...(hint.kind === "type" ? { kind: 1 } : hint.kind === "parameter" ? { kind: 2 } : {}),
          paddingLeft: hint.kind === "value",
          paddingRight: hint.kind === "parameter",
        }));
      },
    },
  });
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;
world.starting(
  siteTypes().then(async (site) => start(await startCompiler({ files: site.files }), site)),
);
