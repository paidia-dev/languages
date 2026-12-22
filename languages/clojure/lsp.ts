/**
 * The language worker of the Clojure package: errors as you type from SCI's own reader and
 * resolver, hover and completion from the documentation of its vars and of the document's, and go
 * to definition. It runs nothing of the document (`analyse` in engine/src/page/engine.cljs).
 *
 * The run worker is a separate one (run.ts), so that a program that never ends restarts the
 * runner and not the editor.
 */
import { type Diagnostic, type Document, type Position, serve } from "@paidia/worker";
import { type Engine, loadEngine, type Thrown } from "./engine.ts";
import { completionItem, hover } from "./names.ts";
import { diagnostic, nameAt } from "./places.ts";

declare const __SCI_VERSION__: string;

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

async function start() {
  const engine: Engine = loadEngine();
  const texts = new Map<string, string>();
  // The document SCI answers about: hover and completion ask about the text just checked.
  let current: { text: string; errors: Thrown[] } | undefined;
  const analyse = (text: string): Thrown[] => {
    if (current?.text !== text) current = { text, errors: engine.analyse(text) };
    return current.errors;
  };
  const at = (text: string, position: Position) => {
    analyse(text);
    const token = nameAt(text, position);
    return token && { ...token, described: engine.describe(token.name) ?? null };
  };

  const definition = (params: unknown) => {
    const { textDocument, position } = params as {
      textDocument: { uri: string };
      position: Position;
    };
    const text = texts.get(textDocument.uri);
    const found = text === undefined ? null : at(text, position)?.described;
    if (text === undefined || !found?.line || !found.column) return null;
    // SCI places a definition at its form: the name is the first of that spelling after it.
    const lines = text.split("\n");
    for (let line = found.line - 1; line < lines.length; line++) {
      const from = line === found.line - 1 ? found.column - 1 : 0;
      for (let i = from; i <= (lines[line]?.length ?? 0); i++) {
        const token = nameAt(text, { line, character: i });
        if (token?.name === found.name && token.start >= from)
          return {
            uri: textDocument.uri,
            range: {
              start: { line, character: token.start },
              end: { line, character: token.end },
            },
          };
      }
    }
    return null;
  };

  serve({
    name: "clojure",
    version: __SCI_VERSION__,
    capabilities: {
      completionProvider: { triggerCharacters: ["/", "-"] },
      definitionProvider: true,
    },
    diagnose: (document: Document): Diagnostic[] => {
      texts.set(document.uri, document.text);
      return analyse(document.text).map((error) => diagnostic(error, document.text));
    },
    hover: (document, position) => {
      const found = at(document.text, position)?.described;
      return found ? hover(found) : null;
    },
    completion: (document, position) => {
      const token = nameAt(document.text, position);
      if (!token || token.name.startsWith(":")) return [];
      analyse(document.text);
      const range = {
        start: { line: position.line, character: token.start },
        end: { line: position.line, character: token.end },
      };
      return (engine.complete(token.name) ?? []).map((d) => completionItem(d, range));
    },
    requests: { "textDocument/definition": definition },
  });
}

world.starting(start());
