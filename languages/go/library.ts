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
  { name: "text", packages: /^(embed|encoding|hash|html|index|io|log|math|text|unique|uuid)\b/ },
  { name: "net", packages: /^(crypto|database|expvar|mime|net)\b/ },
  { name: "rest", packages: /^/ },
];

/** The time zones, `lib/time/zoneinfo.zip` of the release, in the first pack beside the archives. */
export const ZONES = "zoneinfo.zip";

/** `library.json`: the release, and each package by its path. */
export interface LibraryIndex {
  /** Go's version, as `1.27.5`. */
  version: string;
  packages: Record<string, { pack: string; imports: string[] }>;
}

/** A package of the library that programs may import. */
export const isPublic = (path: string): boolean => !isInternal(path);

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Files in one: the length of the header (4 bytes, big-endian), `[[path, size], …]`, the bytes. */
export function pack(files: readonly (readonly [path: string, data: Uint8Array])[]): Uint8Array {
  const header = encoder.encode(JSON.stringify(files.map(([path, data]) => [path, data.length])));
  const start = 4 + header.length;
  const whole = new Uint8Array(files.reduce((size, [, data]) => size + data.length, start));
  new DataView(whole.buffer).setUint32(0, header.length);
  whole.set(header, 4);
  let at = start;
  for (const [, data] of files) {
    whole.set(data, at);
    at += data.length;
  }
  return whole;
}

/** The files of a pack, as views of it. */
export function unpack(whole: Uint8Array): Map<string, Uint8Array> {
  const length = new DataView(whole.buffer, whole.byteOffset).getUint32(0);
  const header = JSON.parse(decoder.decode(whole.subarray(4, 4 + length))) as [string, number][];
  let at = 4 + length;
  return new Map(
    header.map(([path, size]) => {
      at += size;
      return [path, whole.subarray(at - size, at)];
    }),
  );
}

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
