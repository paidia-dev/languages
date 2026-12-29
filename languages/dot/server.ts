/**
 * The worker of the Graphviz package: the language service and the drawing. Graphviz draws a graph of
 * the size that people type in a few milliseconds, so one worker does both.
 *
 * What an editor asks goes to dot-language-support. It finds the errors of the notation at their
 * places; what Graphviz says while it draws (an unknown colour, a label that is not HTML) comes after.
 */
import type { Range } from "@paidia/protocol";
import { type Diagnostic, serve, type TextDocument } from "@paidia/worker";
import {
  createService,
  type DocumentSymbol,
  type SourceFile,
  type SyntaxNode,
  skipTrivia,
  syntaxKind,
} from "dot-language-support";
import { TextDocument as Text } from "vscode-languageserver-textdocument";
import { areasOf } from "../areas.ts";
import { note } from "../show.ts";
import { diagnostics, inWords, onPage, parts, type Result, run } from "./graphviz.ts";

declare const __GRAPHVIZ_VERSION__: string;

const service = createService();
let newest: { document: TextDocument; text: Text; file: SourceFile } | undefined;
/** A document as the service takes it, with its syntax tree. */
function read(document: TextDocument): [Text, SourceFile] {
  if (newest?.document.text !== document.text || newest.document.uri !== document.uri) {
    const text = Text.create(document.uri, "dot", document.version, document.text);
    newest = { document, text, file: service.parseDocument(text) };
  }
  return [newest.text, newest.file];
}

/** The service's messages, and Graphviz's unless they only repeat that the notation is wrong. */
function found(document: TextDocument, { drawn, messages }: Result): Diagnostic[] {
  // Its codes, as `DOT4000`, lead to no page.
  const said = service.validateDocument(...read(document)).map(({ code: _, ...one }) => one);
  const wrong = said.some(({ severity }) => severity === 1);
  return wrong && !drawn ? said : [...said, ...diagnostics(document.text, messages)];
}

const isStatement = (node?: SyntaxNode) => node?.kind === syntaxKind.NodeStatement;

/** Where a text speaks of each node: its own statements with their attributes, then the edges. And the names of clusters. */
function places(document: TextDocument): Map<string, Range[]> {
  const [text, file] = read(document);
  const found = new Map<string, Range[]>();
  for (const { name, firstMention, references = [] } of file.symbols?.values() ?? []) {
    const ranges = [firstMention, ...references]
      .map((name) => (isStatement(name.parent?.parent) && name.parent?.parent) || name)
      .sort((a, b) => Number(isStatement(b)) - Number(isStatement(a)) || a.pos - b.pos)
      .map(({ pos, end, terminator }) => ({
        start: text.positionAt(skipTrivia(document.text, pos)),
        end: text.positionAt(terminator?.pos ?? end),
      }));
    found.set(name, ranges);
  }
  const clusters = ({ name, selectionRange, children }: DocumentSymbol) => {
    if (name.startsWith("cluster") && !found.has(name)) found.set(name, [selectionRange]);
    children.forEach(clusters);
  };
  service.getDocumentSymbols(text, file).forEach(clusters);
  return found;
}

serve({
  name: "graphviz",
  version: __GRAPHVIZ_VERSION__,
  capabilities: {
    completionProvider: { triggerCharacters: ["[", ",", "="] },
    codeActionProvider: { codeActionKinds: ["quickfix", "refactor.rewrite"] },
    renameProvider: { prepareProvider: true },
  },
  diagnoseAfter: 100,
  // With the layout that the reader chose for the drawing: each has warnings of its own, and it is made once.
  diagnose: async (document) => {
    const { engine = "dot" } = document.settings?.["drawing"]?.options ?? {};
    return found(document, await run(document.text, engine));
  },
  hover: (document, position) => service.hover(...read(document), position)?.contents ?? null,
  completion: (document, position) => service.getCompletions(...read(document), position) ?? [],
  requests: {
    "textDocument/definition": ({ position }, _signal, document) =>
      document && service.findDefinition(...read(document), position),
    "textDocument/references": ({ position, context }, _signal, document) =>
      document && service.findReferences(...read(document), position, context),
    "textDocument/documentHighlight": ({ position }, _signal, document) =>
      document && service.getDocumentHighlights(...read(document), position),
    "textDocument/prepareRename": ({ position }, _signal, document) =>
      document && service.prepareRename(...read(document), position),
    "textDocument/rename": ({ position, newName }, _signal, document) =>
      document && service.renameSymbol(...read(document), position, newName),
    "textDocument/foldingRange": (_params, _signal, document) =>
      document && service.getFoldingRanges(...read(document)),
    "textDocument/codeAction": ({ range }, _signal, document) => {
      if (!document) return null;
      const [text, file] = read(document);
      const context = { diagnostics: service.validateDocument(text, file) };
      return service.getCodeActions(text, file, range, context);
    },
  },
  produce: {
    drawing: async ({ document, options }) => {
      const { engine = "dot" } = options;
      const result = await run(document.text, engine);
      const all = found(document, result);
      const failed = all.some(({ severity }) => severity === 1);
      const items = [];
      if (result.drawn) {
        const { svg, graph } = result.drawn;
        const { title, text } = inWords(graph);
        const named = places(document);
        const areas = areasOf(
          parts(result.drawn).map(({ name, ...part }) => ({
            ...part,
            ranges: named.get(name) ?? [],
          })),
        );
        items.push({ kind: "image/svg+xml", data: onPage(svg, title), text, areas });
        if (graph.layout && engine !== "dot" && engine !== graph.layout)
          items.push(
            note(`The text says layout=${graph.layout}, so the choice above does nothing.`),
          );
      }
      if (failed) items.push({ kind: "application/vnd.playground.diagnostics+json", data: all });
      return { status: failed ? "error" : "ok", items };
    },
  },
});
