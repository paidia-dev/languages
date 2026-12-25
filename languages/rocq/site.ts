/**
 * A site's own libraries (docs/plan.md L61) in Rocq: the `.vo` files that ./libraries.ts compiled,
 * by their logical names under `SITE` in coq-lsp's file system; and what the page is told of them.
 */
import { type Library, listLibraries } from "../libraries.ts";
import { unpack } from "../pack.ts";

export const SITE = "/site";
/** Where the documents are: a workspace of coq-lsp's is a directory below the root. */
export const WORK = "/work";
/** The `_CoqProject` of `WORK`, which says that the names of `SITE` begin there. */
export const PROJECT = `-Q ${SITE} ""\n`;

/** coq-lsp's file system in memory (its bundled `fs`), as far as it is used here. */
export interface SiteFs {
  mkdirSync(path: string, options: { recursive: true }): void;
  writeFileSync(path: string, data: Uint8Array): void;
  readFileSync(path: string): Uint8Array;
}

/** What a program can require. */
export interface SiteTheories {
  /** The names that all others begin with, the package's own libraries among them. */
  roots: string[];
  /** The modules that the site added, by their full names. */
  modules: string[];
}

/** What a text has that needs the Standard Library, or a site's library that may need it. */
export const REQUIRES = /\bRequire\b/;

/** The Standard Library among coq-lsp's files, a pack (./repack.py). */
export const STDLIB = "stdlib.pack";

/** Puts the Standard Library, as it was packed, where Rocq looks for it. */
export function placeStdlib(fs: SiteFs, packed: Uint8Array): void {
  // Its directories are there from the start.
  for (const [path, data] of unpack(packed)) fs.writeFileSync(`/${path}`, data);
}

/** Reads what the site added: the files, by their paths under `SITE`, and their names. */
export async function siteTheories(): Promise<SiteTheories & { files: Map<string, Uint8Array> }> {
  const libraries = await listLibraries();
  const packs = await Promise.all(
    libraries
      .flatMap((l) => l.files)
      .map(async (path) => unpack(new Uint8Array(await (await fetch(path)).arrayBuffer()))),
  );
  return {
    files: new Map(packs.flatMap((pack) => [...pack])),
    ...theoriesOf(["Stdlib"], libraries),
  };
}

/** What can be required: the package's own libraries, and those the site added. */
export function theoriesOf(own: readonly string[], libraries: readonly Library[]): SiteTheories {
  const modules = libraries.flatMap((l) => l.modules);
  return { modules, roots: [...new Set([...own, ...modules.map((m) => m.split(".")[0] ?? m)])] };
}

/** The sentence after a `Require` of what is not there. */
export const thereIs = ({ roots }: SiteTheories): string =>
  `This playground has ${roots.join(", ")}.`;

/** A `Require` that goes on to the end: what it is `From`, and the last name's beginning. */
const REQUIRE =
  /(?:\bFrom\s+([\p{L}\p{N}_'.]+)\s+)?\bRequire\s+(?:Import\s+|Export\s+)?(?:[\p{L}\p{N}_'.]*[\p{L}\p{N}_']\s+)*([\p{L}\p{N}_'.]*)$/u;

/**
 * What the site added that a `Require` could name at `offset`, and the name as far as it is
 * typed there; nothing where no module is named.
 */
export function requirable(
  text: string,
  offset: number,
  { modules }: SiteTheories,
): { typed: string; names: string[] } | undefined {
  const sentence = REQUIRE.exec(text.slice(0, offset));
  if (!sentence) return undefined;
  const [, from, typed = ""] = sentence;
  const start = from === undefined ? "" : `${from}.`;
  const names = modules.filter((m) => m.startsWith(start)).map((m) => m.slice(start.length));
  return { typed, names };
}
