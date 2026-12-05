/**
 * The language worker of the JavaScript and TypeScript packages: TypeScript's
 * own language service (typescript.js, loaded as a script) over an in-memory
 * host, serving diagnostics, hover, completion and inlay hints. One build serves both
 * packages; `config.json` (written beside it by the package's module) says
 * which: TypeScript is checked strictly, JavaScript is not type-checked
 * (`checkJs: false`), so it shows only syntax errors, as an editor does.
 *
 * The host holds the open documents and the declaration files of es2023 and
 * a minimal console (libs.json), nothing else: no DOM, no packages. Every
 * file is a module (`moduleDetection: force`), so documents never share a
 * scope. A classic worker (a module worker made from a blob: URL does not
 * start in Chromium inside the frame's opaque origin).
 */
import type * as TS from "typescript";
import { type Document, type Position, serve } from "@code-playgrounds/worker";
import { lineStarts, offsetAt, positionAt } from "./positions.ts";

importScripts("typescript.js");
const ts = (globalThis as unknown as { ts: typeof TS }).ts;

interface Config {
  language: "javascript" | "typescript";
}

const LIB_DIR = "/lib/";
const ENVIRONMENT = "/environment.d.ts";

function compilerOptions(language: Config["language"]): TS.CompilerOptions {
  const { options, errors } = ts.convertCompilerOptionsFromJson(
    {
      target: "es2023",
      lib: ["es2023"],
      module: "esnext",
      moduleResolution: "bundler",
      moduleDetection: "force",
      types: [],
      allowJs: true,
      checkJs: false,
      strict: language === "typescript",
      noEmit: true,
      skipLibCheck: true,
    },
    "/",
  );
  if (errors.length > 0) throw new Error(errors.map((e) => String(e.messageText)).join("\n"));
  return options;
}

/** A file name for a document: its path, with an extension the language service understands. */
function fileName(uri: string, language: Config["language"]): string {
  const path = decodeURIComponent(new URL(uri).pathname);
  const ok = language === "typescript" ? /\.[cm]?tsx?$/ : /\.[cm]?jsx?$/;
  return ok.test(path) ? path : `${path}.${language === "typescript" ? "ts" : "js"}`;
}

const SEVERITY = {
  [1 /* Error */]: 1,
  [0 /* Warning */]: 2,
  [2 /* Suggestion */]: 4,
  [3 /* Message */]: 3,
} as const;

/**
 * What the editor shows as inlay hints, with no setting of the reader's: the names of
 * parameters at literal arguments (`greet(name: "x")`), the types a declaration leaves
 * inferred (variables, properties, parameters of a callback, return types) and enum
 * values. Hints that only repeat what is written beside them stay out: an argument that
 * is the parameter's name, a variable named as its type.
 */
const HINTS: TS.UserPreferences = {
  includeInlayParameterNameHints: "literals",
  includeInlayParameterNameHintsWhenArgumentMatchesName: false,
  includeInlayFunctionParameterTypeHints: true,
  includeInlayVariableTypeHints: true,
  includeInlayVariableTypeHintsWhenTypeMatchesName: false,
  includeInlayPropertyDeclarationTypeHints: true,
  includeInlayFunctionLikeReturnTypeHints: true,
  includeInlayEnumMemberValueHints: true,
};

/** LSP's CompletionItemKind for TypeScript's ScriptElementKind. */
const COMPLETION_KIND: Record<string, number> = {
  method: 2,
  function: 3,
  "local function": 3,
  constructor: 4,
  construct: 4,
  property: 10,
  getter: 10,
  setter: 10,
  var: 6,
  let: 6,
  "local var": 6,
  parameter: 6,
  const: 21,
  class: 7,
  "local class": 7,
  interface: 8,
  module: 9,
  enum: 13,
  "enum member": 20,
  keyword: 14,
  type: 25,
  "type parameter": 25,
  alias: 6,
  string: 12,
};

function start(config: Config, libs: Record<string, string>) {
  const language = config.language;
  const options = compilerOptions(language);
  const documents = new Map<string, { text: string; version: number }>();

  const read = (name: string): string | undefined =>
    documents.get(name)?.text ??
    (name === ENVIRONMENT
      ? libs["environment.d.ts"]
      : name.startsWith(LIB_DIR)
        ? libs[name.slice(LIB_DIR.length)]
        : undefined);

  const service = ts.createLanguageService(
    {
      getCompilationSettings: () => options,
      getScriptFileNames: () => [ENVIRONMENT, ...documents.keys()],
      getScriptVersion: (name) => String(documents.get(name)?.version ?? 0),
      getScriptSnapshot: (name) => {
        const text = read(name);
        return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
      },
      getCurrentDirectory: () => "/",
      getDefaultLibFileName: () => `${LIB_DIR}lib.es2023.d.ts`,
      fileExists: (name) => read(name) !== undefined,
      readFile: read,
      directoryExists: (dir) => dir === "/" || dir === "/lib",
      getDirectories: () => [],
      useCaseSensitiveFileNames: () => true,
    },
    ts.createDocumentRegistry(true, "/"),
  );

  /** Makes the language service see the document's current text; its file name. */
  const sync = (document: Document): string => {
    const name = fileName(document.uri, language);
    const known = documents.get(name);
    if (known === undefined) documents.set(name, { text: document.text, version: 1 });
    else if (known.text !== document.text) {
      known.text = document.text;
      known.version++;
    }
    return name;
  };

  serve({
    name: "typescript",
    version: ts.version,
    capabilities: { completionProvider: { triggerCharacters: ["."] }, inlayHintProvider: true },
    diagnose: (document) => {
      const name = sync(document);
      const starts = lineStarts(document.text);
      return [...service.getSyntacticDiagnostics(name), ...service.getSemanticDiagnostics(name)]
        .filter((d) => d.start !== undefined)
        .map((d) => {
          const start = d.start ?? 0;
          return {
            range: {
              start: positionAt(starts, start),
              end: positionAt(starts, start + (d.length ?? 0)),
            },
            severity: SEVERITY[d.category],
            source: "ts",
            code: d.code,
            message: ts.flattenDiagnosticMessageText(d.messageText, "\n"),
          };
        });
    },
    hover: (document, position: Position) => {
      const name = sync(document);
      const offset = offsetAt(document.text, lineStarts(document.text), position);
      const info = service.getQuickInfoAtPosition(name, offset);
      if (!info) return null;
      const signature = ts.displayPartsToString(info.displayParts);
      const docs = ts.displayPartsToString(info.documentation);
      const tags = (info.tags ?? [])
        .map((t) => `*@${t.name}* ${ts.displayPartsToString(t.text)}`.trim())
        .join("\n\n");
      return [`\`\`\`${language}\n${signature}\n\`\`\``, docs, tags]
        .filter((part) => part !== "")
        .join("\n\n");
    },
    completion: (document, position: Position) => {
      const name = sync(document);
      const offset = offsetAt(document.text, lineStarts(document.text), position);
      const completions = service.getCompletionsAtPosition(name, offset, {});
      return (completions?.entries ?? []).map((entry) => ({
        label: entry.name,
        kind: COMPLETION_KIND[entry.kind] ?? 1,
        detail: entry.kind,
      }));
    },
    requests: {
      // The document is the last one `diagnose` saw: the server runs it on every open and change.
      "textDocument/inlayHint": (params) => {
        const { textDocument, range } = params as {
          textDocument: { uri: string };
          range: { start: Position; end: Position };
        };
        const name = fileName(textDocument.uri, language);
        const text = documents.get(name)?.text;
        if (text === undefined) return [];
        const starts = lineStarts(text);
        const from = offsetAt(text, starts, range.start);
        const to = offsetAt(text, starts, range.end);
        return service
          .provideInlayHints(name, { start: from, length: Math.max(0, to - from) }, HINTS)
          .map((hint) => ({
            position: positionAt(starts, hint.position),
            label: hint.displayParts?.map((part) => part.text).join("") ?? hint.text,
            ...(hint.kind === ts.InlayHintKind.Type
              ? { kind: 1 }
              : hint.kind === ts.InlayHintKind.Parameter
                ? { kind: 2 }
                : {}),
            paddingLeft: hint.whitespaceBefore === true,
            paddingRight: hint.whitespaceAfter === true,
          }));
      },
    },
  });
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;
const json = (path: string) => fetch(path).then((r) => r.json() as Promise<unknown>);
const started = Promise.all([json("config.json"), json("libs.json")]).then(([config, libs]) =>
  start(config as Config, (libs as { files: Record<string, string> }).files),
);
world.starting(started);
