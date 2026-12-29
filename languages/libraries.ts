/**
 * The libraries a site added to a language (docs/plan.md L61), as the workers of every language
 * read them. The package's `libraries.json` lists them; what each holds is in a file of its own,
 * `libraries/<name>…`, in the language's own form. Written when the package is built
 * (./libraries-build.ts).
 */

/** A library, as `libraries.json` lists it. */
export interface Library {
  /** Its name: the published package's, or the site's own in `sources`. */
  name: string;
  version?: string;
  /** What a program imports from it, by the names it writes. */
  modules: string[];
  /** The size of its files, and what a reader downloads of them, in bytes. */
  bytes: number;
  compressed: number;
  /** Its files, by their paths in the package. */
  files: string[];
  /** A published library's licence as its package names it, mostly an SPDX expression, if known. */
  license?: string;
  /** The text of its licence, by its path in the package; no worker loads it. */
  licenseText?: string;
}

/** Reads the package's list. */
export async function listLibraries(): Promise<Library[]> {
  return (await fetch("libraries.json")).json() as Promise<Library[]>;
}

/** Reads what each of them holds, where that is one file of JSON. */
export const readLibraries = <T>(libraries: readonly Library[]): Promise<T[]> =>
  Promise.all(
    libraries.flatMap((l) => l.files).map(async (path) => (await fetch(path)).json() as Promise<T>),
  );

/** The most names a message lists. */
const MOST = 12;

/**
 * What there is to import, for the message about an import that is not there: the modules, or the
 * libraries where the modules are many; empty without a library.
 */
export function available(libraries: readonly Pick<Library, "name" | "modules">[]): string {
  const modules = libraries.flatMap((l) => l.modules);
  const names = modules.length <= MOST ? modules : libraries.map((l) => l.name);
  const more = names.length - MOST;
  return more > 0 ? `${names.slice(0, MOST).join(", ")} and ${more} more` : names.join(", ");
}
