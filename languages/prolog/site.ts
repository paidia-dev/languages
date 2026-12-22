/** The site's libraries for a worker, from the package's files (./libraries.ts wrote them). */
import { available, listLibraries } from "../libraries.ts";
import { unpack } from "../pack.ts";
import type { SiteLibraries } from "./swipl.ts";

export async function siteLibraries(): Promise<SiteLibraries> {
  const libraries = await listLibraries();
  const packs = await Promise.all(
    libraries
      .flatMap((l) => l.files)
      .map(async (path) => unpack(new Uint8Array(await (await fetch(path)).arrayBuffer()))),
  );
  return {
    files: new Map(packs.flatMap((pack) => [...pack])),
    available: available(
      libraries.map((l) => ({ ...l, modules: l.modules.map((name) => `library(${name})`) })),
    ),
  };
}
