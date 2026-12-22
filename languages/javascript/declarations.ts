/**
 * What a site added to the JavaScript or TypeScript package, for the editor (docs/plan.md L61):
 * the files that lead TypeScript to the types of each library, `/node_modules/<name>/…`, from
 * `libraries/<name>.types.pack` (made by ./libraries.ts).
 */
import { available, listLibraries } from "../libraries.ts";
import { unpack } from "../pack.ts";
import { filesOf } from "./library.ts";

export interface SiteTypes {
  /** The files, by their paths from the root. */
  files: Map<string, string>;
  /** What a program can import. */
  modules: ReadonlySet<string>;
  /** The same for a message; empty if there is nothing. */
  available: string;
}

export async function siteTypes(): Promise<SiteTypes> {
  const libraries = await listLibraries();
  const decoder = new TextDecoder();
  const files = new Map<string, string>();
  const packs = filesOf(libraries, ".types.pack").map(
    async (path) => new Uint8Array(await (await fetch(path)).arrayBuffer()),
  );
  for (const pack of await Promise.all(packs))
    for (const [path, data] of unpack(pack)) files.set(path, decoder.decode(data));
  return {
    files,
    modules: new Set(libraries.flatMap((l) => l.modules)),
    available: available(libraries),
  };
}

/** The directories the files are in. */
export function directories(paths: Iterable<string>): Set<string> {
  const found = new Set<string>();
  for (const path of paths)
    for (let at = path.lastIndexOf("/"); at > 0; at = path.lastIndexOf("/", at - 1))
      found.add(path.slice(0, at));
  return found;
}
