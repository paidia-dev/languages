/**
 * The language worker of the ClojureScript package: errors and warnings as you type from the
 * compiler, hover and completion from what it knows of its libraries and of the document, and go to
 * definition. It runs nothing of the document, its macros neither (engine/src/page/compiler.cljs).
 *
 * The run worker is a separate one (run.ts), so that a program that never ends restarts the
 * runner and not the editor.
 */
import { type Diagnostic, type Document, type Position, serve } from "@paidia/worker";
import { type Engine, loadEngine, type Problem } from "./engine.ts";
import { completionItem, hover } from "./names.ts";
import { diagnostic, locals, nameAt } from "./places.ts";

declare const __CLOJURESCRIPT_VERSION__: string;

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

async function start() {
  const engine: Engine = await loadEngine();
  const texts = new Map<string, string>();
  // The document the compiler answers about: hover and completion ask about the text just checked.
  let current: { text: string; problems: Problem[] } | undefined;
  const analyse = (text: string): Problem[] => {
    if (current?.text !== text) current = { text, problems: engine.analyse(text) };
    return current.problems;
  };
  const at = (text: string, position: Position) => {
    analyse(text);
    const token = nameAt(text, position);
    if (!token || locals(text, position).has(token.name)) return null;
    return { ...token, described: engine.describe(token.name) ?? null };
  };

  const definition = (params: unknown) => {
    const { textDocument, position } = params as {
      textDocument: { uri: string };
      position: Position;
    };
    const text = texts.get(textDocument.uri);
    const found = text === undefined ? null : at(text, position)?.described;
    if (text === undefined || !found?.line || !found.column) return null;
    // The compiler places a definition at its form: the name is the first of that spelling after it.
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
    name: "clojurescript",
    version: __CLOJURESCRIPT_VERSION__,
    capabilities: {
      completionProvider: { triggerCharacters: ["/", "-"] },
      definitionProvider: true,
    },
    diagnose: (document: Document): Diagnostic[] => {
      texts.set(document.uri, document.text);
      return analyse(document.text).flatMap((p) => diagnostic(p, document.text) ?? []);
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
      const near = locals(document.text, { line: position.line, character: token.start - 1 });
      return [
        ...[...near].map((name) => ({ name, own: true })),
        ...(engine.complete(token.name) ?? []).filter((d) => !near.has(d.label ?? d.name)),
      ].map((d) => completionItem(d, range));
    },
    requests: { "textDocument/definition": definition },
  });
}

world.starting(start());
