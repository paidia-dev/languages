/**
 * The files beside a program (docs/plan.md L91): which of them it imports, by names relative to itself
 * (`import { greet } from "./greet.js"`), and each as the module that runs. A browser finds a blob: URL's
 * neighbours by no name, so ./library.ts puts the URL of each file where it is imported.
 *
 * The names are those a bundler takes, as the editor has them: with an extension or without, a directory
 * for its `index`, and in TypeScript also `./greet.js` for `greet.ts`. A `.json` file exports its value.
 * Two files that import each other are an error: the URL of a module is made from its text, which holds
 * the URLs of those it imports. `import(…)` may close such a circle, as it asks for the URL when it runs.
 * The editors say so too (`unsaid`), as of JSON that does not parse.
 */
import type { Diagnostic, TextDocument } from "@paidia/worker";
import { escaped, inFile, type Mistake } from "../beside.ts";
import { isError, type Language } from "./language.ts";
import { type Import, isLater, thereIs } from "./library.ts";
import type { RanFile } from "./stack.ts";

/** A module of the program: the document, or a file beside it. */
export interface Module {
  js: string;
  imports: readonly Import[];
  map: string | undefined;
}

type Extension = Language["extension"];

/** What a program imports by its own extension, the first where two files differ in it alone. */
const READS = { ".js": [".js", ".mjs", ".json"], ".ts": [".ts", ".mts", ".js", ".mjs", ".json"] };

export const isRelative = (specifier: string): boolean => /^\.\.?(?:\/|$)/.test(specifier);

/** The path that `specifier` names in the module `from`; none outside the program's directory. */
function pathOf(from: string, specifier: string): string | undefined {
  if (!isRelative(specifier)) return undefined;
  const parts = from.split("/").slice(0, -1);
  for (const part of specifier.split("/")) {
    if (part === "..") {
      if (parts.pop() === undefined) return undefined;
    } else if (part !== "." && part !== "") parts.push(part);
  }
  return parts.join("/");
}

/** The file that `specifier` names in the module `from`, of those there are. */
export function find(
  names: ReadonlySet<string>,
  extension: Extension,
  from: string,
  specifier: string,
): string | undefined {
  const path = pathOf(from, specifier);
  if (path === undefined) return undefined;
  const reads = READS[extension];
  return [
    ...(reads.some((end) => path.endsWith(end)) ? [path] : []),
    ...(extension === ".ts" && /\.m?js$/.test(path) ? [path.replace(/js$/, "ts")] : []),
    ...reads.map((end) => `${path}${end}`),
    ...reads.map((end) => `${path === "" ? "" : `${path}/`}index${end}`),
  ].find((name) => names.has(name));
}

/**
 * The sentence after an import in the module `from` that finds nothing: what there is to import, that no
 * such file is there, or that one is there and cannot be imported.
 */
export function nothingAt(
  specifier: string,
  available: string,
  files: TextDocument["files"],
  extension: Extension,
  from = "",
): string {
  if (!isRelative(specifier)) return thereIs(available);
  const path = pathOf(from, specifier);
  if (!files.some(({ name }) => name === path))
    return `No file beside the code has the name ${specifier.replace(/^(?:\.\/)+/, "")}.`;
  const reads = READS[extension];
  return `${path} is beside the code, but an import takes ${reads.slice(0, -1).join(", ")} and ${reads.at(-1)} files only.`;
}

/** Where the code imports a file, by the last part of its name. */
export function importing(name: string): RegExp {
  const last = name.replace(/\/index\.\w+$/, "").replace(/\.\w+$/, "");
  return new RegExp(
    `(["'\`]\\.{1,2}/(?:[^"'\`\\n]*/)?${escaped(last.split("/").at(-1) ?? "")}(?:\\.\\w+)?["'\`])`,
  );
}

/** The modules of a program that its files are, by name, and what keeps them from running. */
export interface Files {
  modules: Map<string, Module>;
  wrong: Diagnostic[];
  /** What of it no compiler says: JSON that does not parse, and files that import each other. */
  unsaid: Diagnostic[];
  /** The name of the program itself, which a file can import with `import(…)`. */
  main: string;
  /** The URL of each that runs, by name; that of the program too. */
  urls: Map<string, string>;
  /** Those that ran, by URL. */
  ran: Map<string, RanFile>;
  /** The module that a module's import leads to, by name. */
  find(from: string, specifier: string): string | undefined;
}

/** The files that a program reaches, whose own imports are `imports` and whose text is `js`. */
export function filesOf(
  document: TextDocument,
  { js, imports }: Pick<Module, "js" | "imports">,
  language: Language,
): Files {
  const { id, extension } = language;
  const main = `main${extension}`;
  const texts = new Map(document.files.map(({ name, text }) => [name, text]));
  const names = new Set([...texts.keys(), main]);
  const modules = new Map<string, Module>();
  const wrong: Diagnostic[] = [];
  const unsaid: Diagnostic[] = [];
  const mistaken = (name: string, mistakes: Mistake[]) => {
    const said = inFile(document, name, importing(name), mistakes, id);
    wrong.push(said);
    return said;
  };

  const read = (name: string, text: string): Module => {
    if (name.endsWith(".json")) {
      try {
        JSON.parse(text);
      } catch (error) {
        unsaid.push(mistaken(name, [{ message: (error as Error).message }]));
      }
      return {
        js: `export default JSON.parse(${JSON.stringify(text)});`,
        imports: [],
        map: undefined,
      };
    }
    const { diagnostics, js, map } = language.transpile(text, name);
    const errors = diagnostics.filter(isError);
    if (errors.length === 0) return { js, map, imports: language.importsOf(js) };
    mistaken(
      name,
      errors.map(({ range, message }) => ({ line: range.start.line + 1, message })),
    );
    return { js: "", imports: [], map: undefined };
  };

  const program: Module = { js, imports, map: undefined };
  const moduleOf = (name: string) => (name === main ? program : modules.get(name));
  /** What a module imports before it runs, or with `import(…)`. */
  const leadsTo = (name: string, later: boolean): string[] => {
    const module = moduleOf(name);
    return (module?.imports ?? []).flatMap((one) =>
      isLater(module?.js ?? "", one) === later
        ? (find(names, extension, name, one.specifier) ?? [])
        : [],
    );
  };
  const reached = [main];
  for (const from of reached)
    for (const name of [...leadsTo(from, false), ...leadsTo(from, true)])
      if (!reached.includes(name)) {
        modules.set(name, read(name, texts.get(name) ?? ""));
        reached.push(name);
      }

  const done = new Set<string>();
  const circle = (name: string, before: readonly string[]) => {
    if (done.has(name)) return;
    const way = [...before, name];
    for (const to of leadsTo(name, false)) {
      if (!way.includes(to)) circle(to, way);
      else {
        const around = [...way.slice(way.indexOf(to)), to].join(" → ");
        const message = `The files of a playground cannot import each other in a circle: ${around}.`;
        unsaid.push(mistaken(name === main ? to : name, [{ message }]));
      }
    }
    done.add(name);
  };
  for (const name of reached) circle(name, []);
  return {
    ...{ modules, wrong, unsaid, main, urls: new Map(), ran: new Map() },
    find: (from, specifier) => find(names, extension, from, specifier),
  };
}

/** Where a text may import something: also in a comment, and what is a type alone. */
const MAY_IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*(["'])([^"'\n]+)\1/g;
const mayImport = (text: string): Import[] =>
  [...text.matchAll(MAY_IMPORT)].map((found) => {
    const end = found.index + found[0].length;
    const specifier = found[2] ?? "";
    return { specifier, start: end - specifier.length - 2, end };
  });

/**
 * What keeps the files of a program from running and no compiler says (`Files.unsaid`), for its editor.
 * `language` is the run's, which knows what is imported; it is asked for only if the texts look as
 * if there were something: a compiler may have to start for it.
 */
export async function unsaid(
  document: TextDocument,
  extension: Extension,
  language: () => Language | Promise<Language>,
): Promise<Diagnostic[]> {
  const glance: Language = {
    ...{ id: "javascript", extension, importsOf: mayImport },
    transpile: (js) => ({ js, diagnostics: [], map: undefined }),
  };
  const read = (by: Language) => {
    const { js } = by.transpile(document.text);
    return filesOf(document, { js, imports: by.importsOf(js) }, by).unsaid;
  };
  return read(glance).length === 0 ? [] : read(await language());
}
