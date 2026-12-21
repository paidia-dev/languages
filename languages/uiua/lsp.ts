/**
 * The language worker of the Uiua package: diagnostics from Uiua's compiler, hover from its own
 * documentation, completion that puts a glyph for its name, go to definition, and formatting by
 * Uiua's formatter, which turns every name in the document into its glyph. It compiles the
 * document and never runs it (engine/src/editor.rs).
 *
 * The run worker is a separate one (run.ts), so that a program that never ends restarts the
 * runner and not the editor.
 */
import { type Diagnostic, type Document, type Position, serve } from "@paidia/worker";
import { type Analysis, loadEngine } from "./engine.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** The range of the whole text. */
function whole(text: string) {
  const lines = text.split("\n");
  return {
    start: { line: 0, character: 0 },
    end: { line: lines.length - 1, character: (lines.at(-1) ?? "").length },
  };
}

async function start() {
  const engine = await loadEngine();
  const texts = new Map<string, string>();
  // The document compiled last: hover and completion ask about the text just checked.
  let current: { text: string; analysis: Analysis } | undefined;
  const analyse = (text: string): Analysis => {
    if (current?.text !== text) current = { text, analysis: engine.analyse(text) };
    return current.analysis;
  };

  const definition = (params: unknown) => {
    const { textDocument, position } = params as {
      textDocument: { uri: string };
      position: Position;
    };
    const text = texts.get(textDocument.uri);
    if (text === undefined) return null;
    const range = analyse(text).definition(position.line, position.character);
    return range && { uri: textDocument.uri, range };
  };

  const formatting = (params: unknown) => {
    const text = texts.get((params as { textDocument: { uri: string } }).textDocument.uri);
    const formatted = text === undefined ? null : engine.format(text);
    if (text === undefined || formatted === null || formatted === text) return [];
    return [{ range: whole(text), newText: formatted }];
  };

  serve({
    name: "uiua",
    version: engine.version,
    capabilities: {
      completionProvider: { triggerCharacters: ["&", "."] },
      definitionProvider: true,
      documentFormattingProvider: true,
    },
    diagnose: (document: Document): Diagnostic[] => {
      texts.set(document.uri, document.text);
      return analyse(document.text).diagnostics();
    },
    hover: (document, position) => analyse(document.text).hover(position.line, position.character),
    completion: (document, position) =>
      analyse(document.text).completion(position.line, position.character),
    requests: {
      "textDocument/definition": definition,
      "textDocument/formatting": formatting,
    },
  });
}

world.starting(start());
