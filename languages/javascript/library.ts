/**
 * The npm packages and modules of its own that a site added to the JavaScript or TypeScript
 * package (docs/plan.md L61; made by ./libraries.ts), in a run: the program's `import "preact"`
 * becomes the URL of the chunk that holds it (./module.ts). A worker has no import map, and a
 * blob: URL's text cannot import its neighbours by name.
 *
 * Every run has URLs of its own, so that each starts with fresh modules, as it does with a fresh
 * program.
 */
import { available, type Library, listLibraries } from "../libraries.ts";
import type { Files } from "./files.ts";
import type { ModuleSpace } from "./module.ts";

/** `libraries/<name>.run.json`. */
export interface Code {
  /** What a program imports, by the chunk that exports it. */
  entries: Record<string, string>;
  /** The texts of the chunks, which import each other as `./<chunk>`. */
  chunks: Record<string, string>;
}

/** An import of a chunk in another, and one that waits until the code asks for it. */
const STATIC = /(["'`])\.\/(paidia-[\w.-]+\.js)\1/g;
export const DYNAMIC = /\bimport\((["'`])\.\/(paidia-[\w.-]+\.js)\1/g;
/** What `import(…)` of a chunk is in another: two chunks may ask for each other. */
export const IMPORT = 'globalThis["paidia:import"]';
/** What gives the URL of a file to an `import(…)` of it. */
const FILE = 'globalThis["paidia:file"]';

/** Where a program names a module: the literal with its quotes. */
export interface Import {
  specifier: string;
  start: number;
  end: number;
}

/** Whether an import of `js` is an `import(…)`, which leads to its module when it runs. */
export const isLater = (js: string, { start }: Import): boolean =>
  /\bimport\s*\(\s*$/.test(js.slice(Math.max(0, start - 40), start));

/** What may follow the name of a JSON file, which is a module here: `with { type: "json" }`, or the same in `import(…)`. */
const WITH = /^\s*with\s*\{[^{}]*\}/;
const WITH_LATER = /^\s*,\s*\{\s*with\s*:\s*\{[^{}]*\}\s*,?\s*\}/;

/** What the site added, for the runs. */
export interface SiteModules extends Code {
  /** What there is to import, for a message; empty if there is nothing. */
  available: string;
}

/** Reads what the package holds. */
export async function siteModules(): Promise<SiteModules> {
  const libraries = await listLibraries();
  const codes = await Promise.all(
    filesOf(libraries, ".run.json").map(
      async (path) => (await fetch(path)).json() as Promise<Code>,
    ),
  );
  return {
    entries: Object.assign({}, ...codes.map((c) => c.entries)),
    chunks: Object.assign({}, ...codes.map((c) => c.chunks)),
    available: available(libraries),
  };
}

/** The files of the libraries that end so. */
export const filesOf = (libraries: readonly Library[], end: string): string[] =>
  libraries.flatMap((l) => l.files).filter((path) => path.endsWith(end));

/** The sentence after an import that is not there. */
export const thereIs = (names: string): string =>
  `This playground has ${names === "" ? "no library to import" : names}.`;

/**
 * The program with each library and each file that it imports as a URL of `space`; for an `import(…)` of
 * a file a call that gives the URL. The caller adds the program's own URL to those of the files.
 */
export function link(
  program: string,
  imports: readonly Import[],
  { entries, chunks }: Code,
  space: ModuleSpace,
  files?: Files,
): string {
  const urls = new Map<string, string>();
  const url = (chunk: string): string => {
    const known = urls.get(chunk);
    if (known !== undefined) return known;
    const text = (chunks[chunk] ?? "").replace(STATIC, (_, _quote, name: string) =>
      JSON.stringify(url(name)),
    );
    const made = space.add(chunk, text);
    urls.set(chunk, made);
    return made;
  };
  const fileUrl = (name: string): string => {
    const known = files?.urls.get(name);
    if (known !== undefined) return known;
    const { js = "", imports = [], map } = files?.modules.get(name) ?? {};
    const made = space.add(name, withUrls(js, imports, name));
    files?.urls.set(name, made);
    files?.ran.set(made, { name, map });
    return made;
  };
  const withUrls = (js: string, imports: readonly Import[], from: string): string => {
    let linked = js;
    for (const one of [...imports].sort((a, b) => b.start - a.start)) {
      const { specifier, start, end } = one;
      const file = files?.find(from, specifier);
      const later = isLater(js, one);
      let to: string;
      if (Object.hasOwn(entries, specifier)) to = JSON.stringify(url(entries[specifier] ?? ""));
      else if (file === undefined) continue;
      else to = later ? `${FILE}(${JSON.stringify(file)})` : JSON.stringify(fileUrl(file));
      const rest = linked.slice(end);
      linked =
        linked.slice(0, start) +
        to +
        (file?.endsWith(".json") ? rest.replace(later ? WITH_LATER : WITH, "") : rest);
    }
    return linked;
  };
  Object.assign(globalThis, {
    "paidia:import": (chunk: string) => space.load(url(chunk)),
    "paidia:file": fileUrl,
  });
  return withUrls(program, imports, files?.main ?? "main");
}
