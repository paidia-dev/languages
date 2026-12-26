/**
 * The language worker of the .NET packages (C#, F#): the compiler and its own editor services stay in
 * it (languages/csharp/server, languages/fsharp/server) and answer from what the compiler knows.
 *
 * The run worker is a separate one (./run.ts), so that compiling for a run does not hold the editor.
 */
import {
  type CompletionItem,
  type Diagnostic,
  serve,
  type Server,
  type TextDocument,
} from "@paidia/worker";
import { Compiler, Stopped, stoppedAt } from "./compiler.ts";
import { type Config, compilerFiles, documentation, json, references, runtime } from "./files.ts";

/** How long after the first answer the services of an editor load, in milliseconds. */
const WARM_MS = 200;

async function start(): Promise<Server> {
  const [{ language, version }, native, files, texts, { references: known }] = await Promise.all([
    json<Config>("config.json"),
    runtime(),
    compilerFiles(),
    documentation(),
    references(),
  ]);
  const compiler = new Compiler({
    native,
    files,
    references: known,
    documentation: texts,
  });
  const documents = new Map<string, TextDocument>();
  let warm = false;

  /** Asks about a text; what the compiler ends on has no answer. */
  const ask = async <T>(name: string, ...given: unknown[]): Promise<T | null> => {
    try {
      return await compiler.ask<T>(name, ...given);
    } catch (error) {
      if (error instanceof Stopped) return null;
      throw error;
    }
  };
  const about = (params: unknown) => {
    const { textDocument, position } = params as {
      textDocument: { uri: string };
      position?: { line: number; character: number };
    };
    const text = documents.get(textDocument.uri)?.text ?? "";
    return position ? ([text, position.line, position.character] as const) : ([text] as const);
  };

  const formats = language === "csharp";
  return {
    name: language,
    version,
    capabilities: {
      completionProvider: { triggerCharacters: ["."] },
      signatureHelpProvider: { triggerCharacters: ["(", ","] },
    },
    diagnose: async (document) => {
      documents.set(document.uri, document);
      // Only the newest text of those that wait is checked; the page drops what is said of others.
      await compiler.idle();
      if (documents.get(document.uri) !== document) return [];
      try {
        return await compiler.ask<Diagnostic[]>("Diagnose", document.text);
      } catch (error) {
        if (!(error instanceof Stopped)) throw error;
        return [stoppedAt(0, error, language)];
      } finally {
        if (!warm) {
          warm = true;
          setTimeout(() => void ask("Complete", "", 0, 0).catch(console.warn), WARM_MS);
        }
      }
    },
    hover: (document, { line, character }) => ask<string>("Hover", document.text, line, character),
    completion: async (document, { line, character }) =>
      (await ask<CompletionItem[]>("Complete", document.text, line, character)) ?? [],
    requests: {
      "textDocument/definition": async ({ position: { line, character } }, _, { uri, text }) =>
        ((await ask<Pick<Diagnostic, "range">[]>("Definition", text, line, character)) ?? []).map(
          ({ range }) => ({ uri, range }),
        ),
      "textDocument/signatureHelp": (params) => ask("Signature", ...about(params)),
      ...(formats
        ? {
            "textDocument/formatting": async (params: unknown) =>
              (await ask("Format", ...about(params))) ?? [],
          }
        : {}),
    },
  };
}

serve(start());
