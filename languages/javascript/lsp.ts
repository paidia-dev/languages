/**
 * The language worker of the JavaScript package: TypeScript 6's language
 * service (typescript.js, loaded as a script) over an in-memory host, serving
 * diagnostics, hover, completion and what else an editor asks (./requests.ts).
 * JavaScript is not type-checked. With `checkJs` left unset, TypeScript still
 * tells the errors that keep any JavaScript from starting, such as `let a`
 * twice or `await` in a function that is not `async`; `false` would hide them.
 * A name or a property that is nowhere, but is like one that is there, is a
 * hint. Only a check of the types finds it, by a second service of the same
 * files (`checkJs: true`), whose other errors are not told (docs/plan.md L118).
 *
 * The host holds the open documents, the declaration files of ECMAScript and the run's environment
 * (libs.json: ./environment.ts), and those of what the site added (./declarations.ts), nothing
 * else: no DOM. The files beside the code are in the document's directory; a syntax error in one is told
 * where the code imports it, as what else keeps it from running (./files.ts). An import that is neither a file nor the site's is marked. Every
 * file is a module (`moduleDetection: force`), so documents never share a
 * scope. A classic worker (a module worker made from a blob: URL does not
 * start in Chromium inside the frame's opaque origin).
 */
import { offsetAt, positionAt } from "@paidia/protocol";
import {
  type CompletionItem,
  type Position,
  type Server,
  serve,
  type TextDocument,
} from "@paidia/worker";
import type * as TS from "typescript";
import { escaped, inFile } from "../beside.ts";
import { directories, type SiteTypes, siteTypes } from "./declarations.ts";
import { find, importing, nothingAt, unsaid } from "./files.ts";
import { javascript } from "./transpile.ts";
import { requests } from "./requests.ts";

importScripts("typescript.js");
const ts = (globalThis as unknown as { ts: typeof TS }).ts;

const LIB_DIR = "/lib/";
const ENVIRONMENT = "/environment.d.ts";

function compilerOptions(): TS.CompilerOptions {
  const { options, errors } = ts.convertCompilerOptionsFromJson(
    {
      target: "esnext",
      lib: ["esnext"],
      module: "esnext",
      moduleResolution: "bundler",
      moduleDetection: "force",
      types: [],
      allowJs: true,
      noEmit: true,
      skipLibCheck: true,
    },
    "/",
  );
  if (errors.length > 0) throw new Error(errors.map((e) => String(e.messageText)).join("\n"));
  return options;
}

/** A file name for a document: its path, with an extension the language service understands. */
function fileName(uri: string): string {
  const path = decodeURIComponent(new URL(uri).pathname);
  return /\.[cm]?jsx?$/.test(path) ? path : `${path}.js`;
}

/** The files that a program imports, and those of them that are JavaScript. */
const IMPORTED = /\.(?:m?js|json)$/;
const SCRIPT = /\.m?js$/;
const MAIN = "main.js";

/** "Did you mean …?" of a property and of a name. */
const MISSPELT = new Set([2551, 2552]);

/** `x === {}`, which is always false: the one of TypeScript's errors in plain JavaScript that stops no program. */
const ALWAYS_FALSE = 2839;

const SEVERITY = {
  [1 /* Error */]: 1,
  [0 /* Warning */]: 2,
  [2 /* Suggestion */]: 4,
  [3 /* Message */]: 3,
} as const;

/**
 * What a completion may put in beside a name: `this.` before a member, brackets where a property needs
 * them (`o["a-b"]`), and a `case` for each value that is left. TypeScript offers whole methods in its
 * own files only.
 */
const COMPLETES: TS.UserPreferences = {
  includeCompletionsWithInsertText: true,
  includeCompletionsWithSnippetText: true,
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

const language = javascript(ts);

function start(libs: Record<string, string>, site: SiteTypes): Server {
  const options = compilerOptions();
  const documents = new Map<string, { text: string; version: number }>();
  const folders = directories(site.files.keys());
  /** The files beside each document, by the document's name: the paths and the names. */
  const beside = new Map<string, Map<string, string>>();

  const read = (name: string): string | undefined =>
    documents.get(name)?.text ??
    (name === ENVIRONMENT
      ? libs["environment.d.ts"]
      : name.startsWith(LIB_DIR)
        ? libs[name.slice(LIB_DIR.length)]
        : site.files.get(name));

  const host: TS.LanguageServiceHost = {
    getCompilationSettings: () => options,
    getScriptFileNames: () => [
      ENVIRONMENT,
      ...[...documents.keys()].filter((name) => !name.endsWith(".json")),
    ],
    getScriptVersion: (name) => String(documents.get(name)?.version ?? 0),
    getScriptSnapshot: (name) => {
      const text = read(name);
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => "/",
    getDefaultLibFileName: () => `${LIB_DIR}lib.esnext.d.ts`,
    fileExists: (name) => read(name) !== undefined,
    readFile: read,
    directoryExists: (dir) =>
      dir === "/" || dir === "/lib" || folders.has(dir) || directories(documents.keys()).has(dir),
    getDirectories: () => [],
    useCaseSensitiveFileNames: () => true,
  };
  // The two services share the files that they have parsed.
  const registry = ts.createDocumentRegistry(true, "/");
  const service = ts.createLanguageService(host, registry);
  const checked = { ...options, checkJs: true };
  const typed = ts.createLanguageService(
    { ...host, getCompilationSettings: () => checked },
    registry,
  );

  /** The version of a text that a file has: one that came back is not the one that went. */
  let versions = 0;
  const put = (name: string, text: string) => {
    if (documents.get(name)?.text !== text) documents.set(name, { text, version: ++versions });
  };

  /** Makes the language service see the document's current text and the files beside it; its file name. */
  const sync = ({ uri, text, files }: TextDocument): string => {
    const name = fileName(uri);
    const directory = name.slice(0, name.lastIndexOf("/") + 1);
    const now = new Map(files.map((file) => [`${directory}${file.name}`, file.name]));
    now.delete(name);
    for (const path of beside.get(name)?.keys() ?? []) if (!now.has(path)) documents.delete(path);
    beside.set(name, now);
    for (const file of files)
      if (now.has(`${directory}${file.name}`)) put(`${directory}${file.name}`, file.text);
    put(name, text);
    return name;
  };

  /** What is wrong in a file: the syntax, and what else keeps it from starting. */
  const wrongIn = (name: string) => [
    ...service.getSyntacticDiagnostics(name),
    ...service.getSemanticDiagnostics(name),
  ];

  /**
   * The names in a file that may be misspelt. Not told are a property that the text sets, as an object may get
   * more of them, and those that a text with `// @ts-check` has among its errors.
   */
  const misspelt = (name: string, wrong: readonly TS.Diagnostic[]) => {
    const text = read(name) ?? "";
    return typed.getSemanticDiagnostics(name).flatMap((found) => {
      const { code, start = 0, length = 0 } = found;
      if (!MISSPELT.has(code) || wrong.some((d) => d.start === start)) return [];
      const word = escaped(text.slice(start, start + length));
      if (new RegExp(`\\.${word}\\s*=(?!=)`).test(text)) return [];
      return [{ ...found, category: ts.DiagnosticCategory.Suggestion }];
    });
  };

  /** The names of modules in the document's imports. */
  const imported = (name: string): TS.StringLiteralLike[] => {
    const found: TS.StringLiteralLike[] = [];
    const visit = (node: TS.Node) => {
      const from =
        ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
          ? node.moduleSpecifier
          : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
            ? node.arguments[0]
            : undefined;
      if (from && ts.isStringLiteralLike(from)) found.push(from);
      ts.forEachChild(node, visit);
    };
    const file = service.getProgram()?.getSourceFile(name);
    if (file) visit(file);
    return found;
  };

  return {
    name: "javascript",
    version: ts.version,
    capabilities: {
      completionProvider: { triggerCharacters: [".", '"', "'", "/"] },
      signatureHelpProvider: { triggerCharacters: ["(", ",", "<"], retriggerCharacters: [")"] },
      codeActionProvider: { codeActionKinds: ["quickfix"] },
      workspace: { textDocumentContent: { schemes: ["playground"] } },
    },
    diagnose: async (document) => {
      const name = sync(document);
      const names = new Set([MAIN, ...document.files.map((file) => file.name)]);
      const strangers = imported(name).filter(
        ({ text }) => !site.modules.has(text) && find(names, ".js", MAIN, text) === undefined,
      );
      const missing = strangers.map((node) => ({
        range: {
          start: positionAt(document.text, node.getStart()),
          end: positionAt(document.text, node.end),
        },
        // The program does not start without an import; an `import(…)` may be in a `try`.
        severity: ts.isCallExpression(node.parent) ? (2 as const) : (1 as const),
        source: "ts",
        code: 2307,
        message: `Cannot find module '${node.text}'.\n${nothingAt(node.text, site.available, document.files, ".js")}`,
      }));
      const wrong = wrongIn(name);
      const found = [...wrong, ...misspelt(name, wrong)]
        .filter((d) => d.start !== undefined)
        .map((d) => {
          const start = d.start ?? 0;
          return {
            range: {
              start: positionAt(document.text, start),
              end: positionAt(document.text, start + (d.length ?? 0)),
            },
            severity: d.code === ALWAYS_FALSE ? (2 as const) : SEVERITY[d.category],
            source: "ts",
            code: d.code,
            message: ts.flattenDiagnosticMessageText(d.messageText, "\n"),
          };
        });
      const inFiles = [...(beside.get(name) ?? [])].flatMap(([path, file]) => {
        if (!SCRIPT.test(file)) return [];
        const stops = wrongIn(path).filter(({ code }) => code !== ALWAYS_FALSE);
        const wrong = stops.map((d) => ({
          line:
            d.start === undefined
              ? undefined
              : (d.file?.getLineAndCharacterOfPosition(d.start).line ?? 0) + 1,
          message: ts.flattenDiagnosticMessageText(d.messageText, "\n"),
        }));
        return wrong.length === 0 ? [] : [inFile(document, file, importing(file), wrong, "ts")];
      });
      const more = await unsaid(document, ".js", () => language);
      return [...found, ...missing, ...inFiles, ...more];
    },
    hover: (document, position: Position) => {
      const name = sync(document);
      const offset = offsetAt(document.text, position);
      const info = service.getQuickInfoAtPosition(name, offset);
      if (!info) return null;
      const signature = ts.displayPartsToString(info.displayParts);
      const docs = ts.displayPartsToString(info.documentation);
      const tags = (info.tags ?? [])
        .map((t) => `*@${t.name}* ${ts.displayPartsToString(t.text)}`.trim())
        .join("\n\n");
      return [`\`\`\`javascript\n${signature}\n\`\`\``, docs, tags]
        .filter((part) => part !== "")
        .join("\n\n");
    },
    completion: (document, position: Position) => {
      const name = sync(document);
      const offset = offsetAt(document.text, position);
      const inside = imported(name).find(
        // A literal without its last quote ends where the line does.
        (n) => n.getStart() < offset && offset < n.end + (n.isUnterminated ? 1 : 0),
      );
      if (inside)
        return [
          ...document.files.map((file) => `./${file.name}`).filter((file) => IMPORTED.test(file)),
          ...site.modules,
        ].map((module) => ({
          label: module,
          kind: COMPLETION_KIND["module"] ?? 1,
          // The name's slashes are part of it.
          textEdit: {
            range: { start: positionAt(document.text, inside.getStart() + 1), end: position },
            newText: module,
          },
        }));
      const completions = service.getCompletionsAtPosition(name, offset, COMPLETES, {
        ...ts.getDefaultFormatCodeSettings("\n"),
        indentSize: 2,
      });
      return (completions?.entries ?? []).map((entry): CompletionItem => {
        const { name: label, insertText, isSnippet, labelDetails, replacementSpan: span } = entry;
        return {
          label: label + (labelDetails?.detail ?? ""),
          kind: COMPLETION_KIND[entry.kind] ?? 1,
          detail: entry.kind,
          filterText: label,
          ...(isSnippet ? { insertTextFormat: 2 } : {}),
          ...(span
            ? {
                textEdit: {
                  range: {
                    start: positionAt(document.text, span.start),
                    end: positionAt(document.text, span.start + span.length),
                  },
                  newText: insertText ?? label,
                },
              }
            : { insertText: insertText ?? label }),
        };
      });
    },
    requests: requests({
      ts,
      service,
      typed,
      sync,
      library: (name) => (documents.has(name) ? undefined : read(name)),
    }),
  };
}

serve(
  Promise.all([
    fetch("libs.json").then((r) => r.json() as Promise<{ files: Record<string, string> }>),
    siteTypes(),
  ]).then(([libs, site]) => start(libs.files, site)),
);
