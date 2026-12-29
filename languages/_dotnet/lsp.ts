/**
 * The language worker of the .NET packages (C#, F#): the compiler and its own editor services stay in
 * it (languages/csharp/server, languages/fsharp/server) and answer from what the compiler knows.
 *
 * The run worker is a separate one (./run.ts), so that compiling for a run does not hold the editor.
 */
import { ErrorCodes, offsetAt } from "@paidia/protocol";
import {
  type CompletionItem,
  type Diagnostic,
  RpcError,
  serve,
  type Server,
  type TextDocument,
} from "@paidia/worker";
import { Compiler, Stopped, stoppedAt } from "./compiler.ts";
import { type Config, compilerFiles, documentation, json, references, runtime } from "./files.ts";
import { type Edit, Imports } from "./imports.ts";

type Ranged = Pick<Diagnostic, "range">;

interface Completion {
  items: CompletionItem[];
  /** Whether a type can stand there. */
  hasTypes: boolean;
}

/** Why the servers rename nothing, by their word for it. */
const REFUSED = {
  library: "Only the program's own names can be renamed, not those of a library.",
  identifier: "The language does not allow this name.",
  clash: "With this name the program would mean something else, or have errors.",
};
type Refusal = keyof typeof REFUSED;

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
  const imports = new Imports(language, texts);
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
      codeActionProvider: { codeActionKinds: ["quickfix"] },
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
    completion: async (document, { line, character }) => {
      const { text } = document;
      const found = await ask<Completion>("Complete", text, line, character);
      const { items, hasTypes } = found ?? { items: [], hasTypes: false };
      const offset = offsetAt(text, { line, character });
      return hasTypes ? [...items, ...imports.completion(document, offset, items)] : items;
    },
    requests: {
      "textDocument/definition": async ({ position: { line, character } }, _, { uri, text }) =>
        ((await ask<Ranged[]>("Definition", text, line, character)) ?? []).map(({ range }) => ({
          uri,
          range,
        })),
      "textDocument/references": async ({ position, context }, _, { uri, text }) => {
        const { line, character } = position;
        const declared = context.includeDeclaration;
        const found = await ask<Ranged[]>("References", text, line, character, declared);
        return (found ?? []).map(({ range }) => ({ uri, range }));
      },
      "textDocument/prepareRename": async ({ position: { line, character } }, _, { text }) =>
        (await ask<Ranged[]>("PrepareRename", text, line, character))?.[0]?.range ?? null,
      "textDocument/rename": async ({ position, newName }, _, { uri, text }) => {
        const { line, character } = position;
        const edits = await ask<Edit[] | Refusal>("Rename", text, line, character, newName);
        if (typeof edits === "string") throw new RpcError(ErrorCodes.RequestFailed, REFUSED[edits]);
        return edits && { changes: { [uri]: edits } };
      },
      "textDocument/codeAction": ({ context }, _, document) =>
        imports.fixes(document, context.diagnostics),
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
