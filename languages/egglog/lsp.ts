/**
 * The language worker of the egglog package: egglog's own errors and warnings as you type, hover
 * and completion from the document's declarations and from egglog's own documentation, and go to
 * definition. It type-checks the document and never runs it (engine/src/editor.rs).
 *
 * The run worker is a separate one (run.ts), so that a program that never ends restarts the
 * runner and not the editor.
 */
import { type Diagnostic, type Document, type Position, serve } from "@paidia/worker";
import { type Analysis, loadEngine, VERSION } from "./engine.ts";
import { completion, hover, type Reference, tokenAt } from "./names.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

async function start() {
  const [engine, reference] = await Promise.all([
    loadEngine(),
    fetch("reference.json").then((r) => r.json() as Promise<Reference>),
  ]);
  const texts = new Map<string, string>();
  // The document checked last: hover and completion ask about the text just checked.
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
    const token = text === undefined ? null : tokenAt(text, position);
    if (text === undefined || !token) return null;
    const found = analyse(text).names.find((n) => n.name === token.text);
    return found ? { uri: textDocument.uri, range: found.range } : null;
  };

  serve({
    name: "egglog",
    version: VERSION,
    capabilities: {
      completionProvider: { triggerCharacters: ["$", ":", "-"] },
      definitionProvider: true,
    },
    diagnose: (document: Document): Diagnostic[] => {
      texts.set(document.uri, document.text);
      return analyse(document.text).diagnostics;
    },
    hover: (document, position) => {
      const token = tokenAt(document.text, position);
      return token && hover(token, analyse(document.text).names, reference);
    },
    completion: (document, position) => {
      const token = tokenAt(document.text, position);
      if (!token) return [];
      return completion(token, position.line, analyse(document.text).names, reference);
    },
    requests: { "textDocument/definition": definition },
  });
}

world.starting(start());
