/**
 * The language worker of the Python package: ty, Astral's type checker and
 * language server, built to WebAssembly (`ty_wasm`, modules/languages/_python/ty.nix),
 * behind the three requests the editor makes: diagnostics, hover and
 * completion. ty's `Workspace` keeps each open document as a file of an
 * in-memory project; its vendored typeshed supplies the standard library. The
 * packages a site chose (Pyodide's wheels, run.ts) come as their Python files,
 * `site-packages.json`, written into the project at start.
 *
 * The glue (`ty_wasm.js`, `--target no-modules`) is a classic script that
 * defines `wasm_bindgen`; this worker loads it with `importScripts`, and
 * the module with `fetch`, both from the package's own files. Positions are
 * 0-based in the protocol and 1-based in ty; both count UTF-16 code units.
 */
import { type Diagnostic, type Document, type Position, serve } from "@paidia/worker";

interface Range {
  start: TyPosition;
  end: TyPosition;
}
interface TyPosition {
  line: number;
  column: number;
}
interface TyDiagnostic {
  message(): string;
  id(): string;
  severity(): number;
  toRange(workspace: Workspace): Range | undefined;
  free(): void;
}
interface Handle {
  free(): void;
}
/** An edit that goes with a completion, such as the import it needs. */
interface TyEdit {
  range: Range;
  new_text: string;
}
interface Completion {
  name: string;
  kind: number | undefined;
  detail: string | undefined;
  /** What goes in where it is not the name: `sep=`, or a name behind its module. */
  insert_text: string | undefined;
  additional_text_edits: TyEdit[] | undefined;
}
interface Workspace {
  openFile(path: string, contents: string): Handle;
  updateOptions(options: unknown): void;
  updateFile(handle: Handle, contents: string): void;
  closeFile(handle: Handle): void;
  checkFile(handle: Handle): TyDiagnostic[];
  hover(handle: Handle, position: TyPosition): { markdown: string } | undefined;
  completions(handle: Handle, position: TyPosition): Completion[];
  semanticTokens(handle: Handle): SemanticToken[];
}
interface SemanticToken {
  readonly kind: number;
  readonly range: Range;
  free(): void;
}
interface TyModule {
  (options: { module_or_path: Response }): Promise<unknown>;
  Workspace: new (root: string, encoding: number, options: unknown) => Workspace;
  Position: new (line: number, column: number) => TyPosition;
  PositionEncoding: { Utf16: number };
  version(): string;
}

importScripts("ty_wasm.js");
declare const wasm_bindgen: TyModule;

/**
 * ty's semantic token kinds, in its enum's order (SemanticTokenKind in
 * ty_wasm.js), as LSP's standard token types: the legend.
 */
const TOKEN_TYPES = [
  "namespace",
  "class",
  "parameter",
  "parameter",
  "parameter",
  "variable",
  "property",
  "function",
  "method",
  "keyword",
  "string",
  "number",
  "decorator",
  "enumMember",
  "typeParameter",
  "operator",
  "regexp",
];

/** ty's severities (Info, Warning, Error, Fatal, Hint), as LSP's. */
const SEVERITY = [3, 2, 1, 1, 4] as const;

/** The path a document has in ty's project: its own, as a Python file. */
function pathOf(document: Document): string {
  const path = decodeURIComponent(new URL(document.uri).pathname);
  return /\.pyi?$/.test(path) ? path : `${path}.py`;
}

/**
 * Where the site's packages are in ty's project, a module search path of its own (ty's
 * `extra-paths`): the Python files of `site-packages.json`, which the package has only when the
 * site chose packages (modules/languages/python.nix).
 */
const SITE_PACKAGES = "/site-packages";

/** The site's packages as ty sees them: each Python file's path in site-packages and its text. */
async function sitePackages(): Promise<Record<string, string>> {
  const files = (globalThis as unknown as { playground: { files: readonly string[] } }).playground
    .files;
  if (!files.includes("site-packages.json")) return {};
  return (await fetch("site-packages.json").then((r) => r.json())) as Record<string, string>;
}

async function start() {
  await wasm_bindgen({ module_or_path: await fetch("ty_wasm_bg.wasm") });
  // CPython 3.14 on Emscripten is what the program runs on (run.ts).
  const environment = { "python-version": "3.14", "python-platform": "emscripten" };
  const workspace = new wasm_bindgen.Workspace("/", wasm_bindgen.PositionEncoding.Utf16, {
    environment,
  });
  const packages = Object.entries(await sitePackages());
  if (packages.length > 0) {
    // Written once and never checked: ty reads them when a program imports them. The search
    // path must exist when it is set.
    for (const [path, text] of packages) workspace.openFile(`${SITE_PACKAGES}/${path}`, text);
    workspace.updateOptions({ environment: { ...environment, "extra-paths": [SITE_PACKAGES] } });
  }
  const files = new Map<string, { handle: Handle; text: string }>();
  const at = (p: Position): TyPosition => new wasm_bindgen.Position(p.line + 1, p.character + 1);

  /** The document's file in ty's project, with its current text. */
  const sync = (document: Document): Handle => {
    const known = files.get(document.uri);
    if (known === undefined) {
      const handle = workspace.openFile(pathOf(document), document.text);
      files.set(document.uri, { handle, text: document.text });
      return handle;
    }
    if (known.text !== document.text) {
      workspace.updateFile(known.handle, document.text);
      known.text = document.text;
    }
    return known.handle;
  };

  // The first check reads the standard library's stubs: do it before a reader waits for it.
  const warm = workspace.openFile("/warm-up.py", "import os\nprint(os.getcwd())\n");
  workspace.checkFile(warm).forEach((d) => {
    d.free();
  });
  workspace.closeFile(warm);

  serve({
    name: "ty",
    version: wasm_bindgen.version(),
    capabilities: {
      completionProvider: { triggerCharacters: ["."] },
      semanticTokensProvider: {
        legend: { tokenTypes: TOKEN_TYPES, tokenModifiers: [] },
        full: true,
      },
    },
    requests: {
      // LSP's relative encoding; a token over several lines is left out.
      "textDocument/semanticTokens/full": (params) => {
        const uri = (params as { textDocument?: { uri?: string } }).textDocument?.uri;
        const known = uri === undefined ? undefined : files.get(uri);
        if (!known) return { data: [] };
        const tokens = workspace
          .semanticTokens(known.handle)
          .map((t) => {
            const token = {
              line: t.range.start.line - 1,
              start: t.range.start.column - 1,
              length: t.range.end.column - t.range.start.column,
              single: t.range.start.line === t.range.end.line,
              kind: t.kind,
            };
            t.free();
            return token;
          })
          .filter((t) => t.single && t.length > 0)
          .sort((a, b) => a.line - b.line || a.start - b.start);
        const data: number[] = [];
        let line = 0;
        let start = 0;
        for (const t of tokens) {
          data.push(
            t.line - line,
            t.line === line ? t.start - start : t.start,
            t.length,
            t.kind,
            0,
          );
          line = t.line;
          start = t.start;
        }
        return { data };
      },
    },
    diagnose: (document) => {
      const handle = sync(document);
      const found: Diagnostic[] = [];
      for (const d of workspace.checkFile(handle)) {
        const range = d.toRange(workspace);
        if (range !== undefined)
          found.push({
            range: {
              start: { line: range.start.line - 1, character: range.start.column - 1 },
              end: { line: range.end.line - 1, character: range.end.column - 1 },
            },
            severity: SEVERITY[d.severity()] ?? 1,
            source: "ty",
            code: d.id(),
            message: d.message(),
          });
        d.free();
      }
      return found;
    },
    hover: (document, position) =>
      workspace.hover(sync(document), at(position))?.markdown.trim() || null,
    completion: (document, position) =>
      workspace.completions(sync(document), at(position)).map((c, i) => ({
        label: c.name,
        insertText: c.insert_text ?? c.name,
        // ty gives the likeliest first.
        sortText: String(i).padStart(5, "0"),
        // ty's kinds are LSP's, shifted down by one (Text is 0, LSP's is 1).
        kind: c.kind === undefined ? 1 : c.kind + 1,
        ...(c.detail === undefined ? {} : { detail: c.detail }),
        // The import a name needs goes in with it (the framework's D187).
        ...(c.additional_text_edits === undefined || c.additional_text_edits.length === 0
          ? {}
          : {
              additionalTextEdits: c.additional_text_edits.map((e) => ({
                range: {
                  start: { line: e.range.start.line - 1, character: e.range.start.column - 1 },
                  end: { line: e.range.end.line - 1, character: e.range.end.column - 1 },
                },
                newText: e.new_text,
              })),
            }),
      })),
  });
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;
world.starting(start());
