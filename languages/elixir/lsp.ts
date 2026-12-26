/**
 * The language worker of the Elixir package: Elixir's own parser finds the errors of syntax as
 * the text changes, and its formatter formats it. What else the compiler finds, a run marks: to
 * compile a module is to run its body and its macros, which waits for the reader. Hover,
 * completion and definitions come from Elixir's documentation and the text (docs.ts).
 *
 * The same virtual machine as the outputs', so that a page downloads one.
 */
import { serve, type Server } from "@paidia/worker";
import { checker, placed } from "../erlang/output.ts";
import { lines } from "../erlang/places.ts";
import { completion, definition, type Docs, hover } from "./docs.ts";
import { FILE, startElixir } from "./machine.ts";

async function serveEditor(): Promise<Server> {
  const [machine, docs, { version }] = await Promise.all([
    startElixir(),
    fetch("docs.json").then((r) => r.json() as Promise<Docs>),
    fetch("config.json").then((r) => r.json() as Promise<{ version: string }>),
  ]);
  const ask = checker(startElixir, machine);
  /** The open documents, for a request that names one. */
  const texts = new Map<string, string>();
  return {
    name: "elixir",
    version,
    capabilities: {
      completionProvider: { triggerCharacters: [".", "@"] },
    },
    diagnose: async ({ uri, text }) => {
      texts.set(uri, text);
      const { diagnostics } = await ask({ do: "check", text, file: FILE });
      return placed(diagnostics ?? [], { text, firstLine: 0 }, "elixir");
    },
    hover: (document, position) => hover(docs, document.text, position),
    completion: (document, position) => completion(docs, document.text, position),
    requests: {
      "textDocument/definition": ({ position }, _, document) => definition(document, position),
      "textDocument/formatting": async (params) => {
        const { uri } = (params as { textDocument: { uri: string } }).textDocument;
        const text = texts.get(uri);
        if (text === undefined) return null;
        const { status, text: newText } = await ask({ do: "format", text, file: FILE });
        // A text with an error of syntax stays as it is; the editor marks the error.
        if (status !== "ok" || newText === undefined || newText === text) return [];
        const all = lines(text);
        const end = { line: all.length - 1, character: (all.at(-1) ?? "").length };
        return [{ range: { start: { line: 0, character: 0 }, end }, newText }];
      },
    },
  };
}

serve(serveEditor());
