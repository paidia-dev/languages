/**
 * Go's standard library as the package holds it, made at build time by ./pack.ts: for the run,
 * each package's archive as the compiler wrote it, in a few packs, so that a program loads those
 * its imports need; for the language server, the library's sources in one pack and what it computed
 * of them (./cache.ts) in another.
 */
import { fileHead, isInternal } from "./imports.ts";

/**
 * The library's packs, in order: each has the packages named and what they import, less what the
 * packs before it have. A run needs `core` always; the last takes the rest.
 */
export const PACKS: { name: string; packages: RegExp }[] = [
  {
    name: "core",
    packages:
      /^(bufio|bytes|cmp|container\/\w+|context|errors|flag|fmt|io|iter|log|maps|math|math\/(bits|cmplx|rand|rand\/v2)|os|path|path\/filepath|regexp|runtime|runtime\/debug|slices|sort|strconv|strings|sync|sync\/atomic|text\/tabwriter|time|unicode|unicode\/\w+|unsafe)$/,
  },
  // Of its own, for the page's tests (docs/plan.md L67): the packs after it need it too.
  { name: "testing", packages: /^testing$/ },
  { name: "text", packages: /^(embed|encoding|hash|html|index|io|log|math|text|unique|uuid)\b/ },
  { name: "net", packages: /^(crypto|database|expvar|mime|net)\b/ },
  { name: "rest", packages: /^/ },
];

/** A pack's file in the package. */
export const packFile = (name: string): string => `library/${name}.pack`;

/** The time zones, `lib/time/zoneinfo.zip` of the release, in the first pack beside the archives. */
export const ZONES = "zoneinfo.zip";

/** `library.json`: the release, and each package by its path, with the file of its pack. */
export interface LibraryIndex {
  /** Go's version, as `1.27.5`. */
  version: string;
  packages: Record<string, { pack: string; imports: string[] }>;
}

/**
 * The files of a site's module (docs/plan.md L61, ./libraries.ts), by their ends: what each of its
 * packages imports, for the run to know which packs it needs; the archives; and for the language
 * server the sources by their absolute paths, what `go list` says of them (`LISTED`), and what the
 * server computed of them, under `CACHED`.
 */
export const ADDED = { imports: ".json", run: ".run.pack", editor: ".editor.pack" } as const;
export type AddedImports = Record<string, string[]>;
export const LISTED = "packages.json";
export const CACHED = "cache/";

/** What is said of an import that is not there; `there` lists the site's own libraries, if any. */
export const notThere = (path: string, there: string): string =>
  `package ${path} is not in std, and this playground has ${there === "" ? "the standard library only" : `beside it only ${there}`}`;

/** A package of the library that programs may import. */
export const isPublic = (path: string): boolean => !isInternal(path);

/** The packages `paths` need, themselves included, by their paths in `index`; unknown ones left out. */
export function closure(index: LibraryIndex, paths: Iterable<string>): Set<string> {
  const needed = new Set<string>();
  const visit = (path: string) => {
    const found = index.packages[path];
    if (found === undefined || needed.has(path)) return;
    needed.add(path);
    found.imports.forEach(visit);
  };
  for (const path of paths) visit(path);
  return needed;
}

/** The library's packages a program's files import. */
export function importsOf(index: LibraryIndex, texts: Iterable<string>): Set<string> {
  const imports = new Set<string>();
  for (const text of texts)
    for (const path of fileHead(text).imports.keys())
      if (isPublic(path) && index.packages[path] !== undefined) imports.add(path);
  return imports;
}
