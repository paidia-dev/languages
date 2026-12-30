/**
 * The language worker of the Python package: ty, Astral's type checker and
 * language server, built to WebAssembly (`ty_wasm`, modules/languages/_python/ty.nix),
 * behind diagnostics, hover, completion, the colours of names and what else an
 * editor asks (./requests.ts). ty's `Workspace` keeps each open document as a file of an
 * in-memory project; its vendored typeshed supplies the standard library. The
 * packages a site chose (Pyodide's wheels, run.ts) come as their Python files,
 * `site-packages.json`, written into the project at start. The files beside the
 * code are in the document's directory, where its imports are looked for first,
 * as Python does; an error in one is told where the code imports it.
 *
 * The glue (`ty_wasm.js`, `--target no-modules`) is a classic script that
 * defines `wasm_bindgen`; this worker loads it with `importScripts`, and
 * the module with `fetch`, both from the package's own files. Positions are
 * 0-based in the protocol and 1-based in ty; both count UTF-16 code units.
 */
import {
  type Diagnostic,
  type Position,
  type Server,
  serve,
  type TextDocument,
} from "@paidia/worker";
import { escaped, inFile } from "../beside.ts";
import { rangeOf, requests } from "./requests.ts";
import { added, thereIs } from "./site.ts";
import type { Handle, TyModule, TyPosition } from "./ty.ts";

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

const PYTHON = /\.pyi?$/;

/** The path a document has in ty's project: its own, as a Python file. */
function pathOf(document: TextDocument): string {
  const path = decodeURIComponent(new URL(document.uri).pathname);
  return PYTHON.test(path) ? path : `${path}.py`;
}

/**
 * Where the site's packages are in ty's project, a module search path of its own (ty's
 * `extra-paths`): the Python files of `site-packages.json`, which the package has only when the
 * site chose packages (modules/languages/_python/package.nix).
 */
const SITE_PACKAGES = "/site-packages";

/** Where a program imports the module of a file: `greet.py`, `shapes/__init__.py`, `shapes/round.py`. */
const importing = (name: string) => {
  const module = name.replace(PYTHON, "").replace(/\/__init__$/, "");
  const last = module.split("/").at(-1) ?? "";
  return new RegExp(`^[ \\t]*(?:from|import)\\b.*?\\b(${escaped(last)})\\b`, "m");
};

/** The site's packages as ty sees them: each Python file's path in site-packages and its text. */
async function sitePackages(): Promise<Record<string, string>> {
  const files = (globalThis as unknown as { playground: { files: readonly string[] } }).playground
    .files;
  if (!files.includes("site-packages.json")) return {};
  return (await fetch("site-packages.json").then((r) => r.json())) as Record<string, string>;
}

async function start(): Promise<Server> {
  await wasm_bindgen({ module_or_path: await fetch("ty_wasm_bg.wasm") });
  // CPython 3.14 on Emscripten is what the program runs on (run.ts).
  const environment = { "python-version": "3.14", "python-platform": "emscripten" };
  const workspace = new wasm_bindgen.Workspace("/", wasm_bindgen.PositionEncoding.Utf16, {
    environment,
  });
  /** ty's settings: where it looks for a program's modules, by the program's directory. */
  let paths: Record<string, string[]> = {};
  const look = (more: typeof paths) => {
    paths = { ...paths, ...more };
    workspace.updateOptions({ environment: { ...environment, ...paths } });
  };
  const packages = await sitePackages();
  if (Object.keys(packages).length > 0) {
    // Written once and never checked: ty reads them when a program imports them. The search
    // path must exist when it is set.
    for (const [path, text] of Object.entries(packages))
      workspace.openFile(`${SITE_PACKAGES}/${path}`, text);
    look({ "extra-paths": [SITE_PACKAGES] });
  }
  const libraries = await added();
  /** What a program can import, but for the standard library. */
  const importable = (uri: string) => [
    ...libraries.flatMap(({ modules }) => modules),
    ...[...(placed.get(uri)?.values() ?? [])].map((name) => name.replace(PYTHON, "").split("/")[0]),
  ];
  /** ty's message, and of an import of a library that is not there what is. */
  const told = (uri: string, message: string) => {
    const [, module] = /^Cannot resolve imported module `([^.`]+)/.exec(message) ?? [];
    return module === undefined || importable(uri).includes(module)
      ? message
      : `${message}\n${thereIs(libraries)}`;
  };
  const files = new Map<string, { handle: Handle; text: string }>();
  /** The files beside the documents, by their path in ty's project, and those of each document. */
  const beside = new Map<string, { handle: Handle; text: string }>();
  const placed = new Map<string, Map<string, string>>();
  const at = (p: Position): TyPosition => new wasm_bindgen.Position(p.line + 1, p.character + 1);

  /** Puts the files of a document into its directory, and those that are gone out of it. */
  const place = ({ uri, files }: TextDocument, main: string) => {
    const directory = main.slice(0, main.lastIndexOf("/"));
    const now = new Map(
      files
        .filter(({ name }) => PYTHON.test(name) && `${directory}/${name}` !== main)
        .map(({ name }) => [`${directory}/${name}`, name]),
    );
    for (const path of placed.get(uri)?.keys() ?? []) {
      const old = now.has(path) ? undefined : beside.get(path);
      if (old) workspace.closeFile(old.handle);
      if (old) beside.delete(path);
    }
    placed.set(uri, now);
    const changed = new Set<string>();
    for (const { name, text } of files) {
      const path = `${directory}/${name}`;
      if (!now.has(path)) continue;
      const known = beside.get(path);
      if (known === undefined) {
        beside.set(path, { handle: workspace.openFile(path, text), text });
        for (let dir = path; dir !== directory; ) {
          dir = dir.slice(0, dir.lastIndexOf("/"));
          changed.add(dir);
        }
      } else if (known.text !== text) {
        workspace.updateFile(known.handle, text);
        known.text = text;
      }
    }
    // ty learns of a new directory only from a file that comes or goes beside it.
    for (const dir of changed) workspace.closeFile(workspace.openFile(`${dir}/__beside__.py`, ""));
    // Before the standard library: a program's own `random.py` is the one it imports. A document without
    // files sees those of no other.
    const root = now.size > 0 ? directory : "/";
    if ((paths["root"]?.[0] ?? "/") !== root) look({ root: [root] });
  };

  /** The document's file in ty's project, with its current text, the files beside it there too. */
  const sync = (document: TextDocument): Handle => {
    place(document, pathOf(document));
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

  return {
    name: "ty",
    version: wasm_bindgen.version(),
    capabilities: {
      completionProvider: { triggerCharacters: ["."] },
      signatureHelpProvider: { triggerCharacters: ["(", ","], retriggerCharacters: [")"] },
      codeActionProvider: { codeActionKinds: ["quickfix"] },
      workspace: { textDocumentContent: { schemes: ["playground"] } },
      semanticTokensProvider: {
        legend: { tokenTypes: TOKEN_TYPES, tokenModifiers: [] },
        full: true,
      },
    },
    requests: {
      ...requests({
        ty: wasm_bindgen,
        workspace,
        open: (document) => ({ handle: sync(document), path: pathOf(document) }),
        sitePackage: (path) => {
          const name = path.startsWith(`${SITE_PACKAGES}/`)
            ? path.slice(SITE_PACKAGES.length + 1)
            : "";
          return Object.hasOwn(packages, name) ? packages[name] : undefined;
        },
      }),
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
            range: rangeOf(range),
            severity: SEVERITY[d.severity()] ?? 1,
            source: "ty",
            code: d.id(),
            message: told(document.uri, d.message()),
          });
        d.free();
      }
      for (const [path, name] of placed.get(document.uri) ?? []) {
        const file = beside.get(path);
        if (file === undefined) continue;
        const wrong = workspace.checkFile(file.handle).flatMap((d) => {
          const line = d.toRange(workspace)?.start.line;
          const mistake = { line, message: d.message() };
          const isError = SEVERITY[d.severity()] === 1;
          d.free();
          return isError ? [mistake] : [];
        });
        if (wrong.length > 0) found.push(inFile(document, name, importing(name), wrong, "ty"));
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
                range: rangeOf(e.range),
                newText: e.new_text,
              })),
            }),
      })),
  };
}

serve(start());
