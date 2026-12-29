/**
 * The libraries a site added to the Ruby package (docs/plan.md L61, L62), as ./libraries.ts wrote
 * them when it was built: `libraries/<name>.json`, a `SiteLibrary`, and `libraries/<name>.pack`, its
 * files by their paths in Ruby's file system. A gem lies where RubyGems installs one, the site's own
 * code in `site_ruby`; the signatures are where RBS has those of the standard library.
 */
import { available, type Library, listLibraries } from "../libraries.ts";
import { unpack } from "../pack.ts";

export interface SiteLibrary {
  /** The directories that `require` looks in, beside Ruby's own. */
  paths: string[];
}

export interface Site {
  /** What a program can load. */
  files: Record<string, Uint8Array>;
  /** The signatures, which only the server reads (./server.rb). */
  signatures: Record<string, Uint8Array>;
  /** Ruby's options for them. */
  options: string[];
  /** What there is to `require`, in a sentence, for the message about a file that is not there. */
  there: string;
}

/** Where RBS looks for the signatures of libraries. */
export const SIGNATURES = "types/stdlib/";

export function siteOf(
  libraries: readonly Library[],
  held: readonly SiteLibrary[],
  packs: readonly Uint8Array[],
): Site {
  const names = available(libraries);
  const all = packs.flatMap((pack) => [...unpack(pack)]);
  const signature = ([path]: [string, unknown]) => path.startsWith(SIGNATURES);
  return {
    files: Object.fromEntries(all.filter((file) => !signature(file))),
    signatures: Object.fromEntries(all.filter(signature)),
    options: held.flatMap(({ paths }) => paths.map((path) => `-I/${path}`)),
    there:
      names === ""
        ? "This playground has Ruby's standard library, as far as it runs in a browser, and no other."
        : `This playground has ${names}, besides Ruby's standard library.`,
  };
}

/** Reads them from the package. */
export async function loadSite(): Promise<Site> {
  const libraries = await listLibraries();
  const file = (end: string) =>
    Promise.all(
      libraries.flatMap((l) => l.files.filter((f) => f.endsWith(end))).map((f) => fetch(f)),
    );
  const [held, packs] = await Promise.all([file(".json"), file(".pack")]);
  return siteOf(
    libraries,
    await Promise.all(held.map((r) => r.json() as Promise<SiteLibrary>)),
    await Promise.all(packs.map(async (r) => new Uint8Array(await r.arrayBuffer()))),
  );
}
