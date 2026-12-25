/**
 * What is the same for every language when its package is built with a site's own libraries
 * (docs/plan.md L61). A language's `libraries.ts` makes the files of each library and calls
 * `buildLibraries`, which stops at two that give one module, writes the files, the texts of
 * the licences (./licences.ts) and `libraries.json` (./libraries.ts), and prints of each its licence
 * and what it costs:
 *
 *   node languages/<id>/libraries.ts <given.json> <out-dir> …
 *
 * `given.json` is what modules/languages/_libraries.nix writes of the site's `libraries` and
 * `sources`. A library that cannot be in the package stops the build with its name and the reason:
 *
 *   paidia: lua: lpeg: it has a C part (lib/lua/5.5/lpeg.so), which this Lua cannot load
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
// The global one may be another program's: Go's language server runs with one of its own.
import process from "node:process";
import { brotliCompressSync } from "node:zlib";
import type { Library } from "./libraries.ts";
import { type Licence, licenceIn } from "./licences.ts";

/** What the site named. */
export interface Given {
  /** The language's id. */
  language: string;
  /** Published packages, each with those it needs. */
  libraries: {
    name: string;
    version?: string;
    path: string;
    neededBy?: string;
    /** What its package says of its licence, and its source, where that is not at `path`. */
    license?: string | string[];
    source?: string;
  }[];
  /** The site's own code: the modules of a file or a directory, or its place alone. */
  sources: { name: string; path?: string; modules?: Record<string, string> }[];
}

/** One library as the language's workers read it. */
export interface Made {
  name: string;
  version?: string | undefined;
  /** What a program imports from it. */
  modules: string[];
  /** Its files by what follows its name: `{ ".json": … }` is `libraries/<name>.json`. */
  files: Record<string, string | Uint8Array>;
  /** The size of what it has elsewhere, which is not among the files. */
  bytes?: number;
  /** A published library's (`licenceOf`); the site's own code has none here. */
  licence?: Licence | undefined;
}

/** Why a library cannot be in the package. */
export class Refused extends Error {
  constructor(library: string, reason: string) {
    super(`${library}: ${reason}`);
  }
}

/** The text of a file of `library`. */
export function readText(library: string, path: string): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(path));
  } catch {
    throw new Refused(library, `${basename(path)} is not UTF-8 text`);
  }
}

/** The licence of a published library, by its package's word and the text in its source, or beside it. */
export function licenceOf({ source, path, license }: Given["libraries"][number]): Licence {
  const found = source === undefined ? undefined : licenceIn(source, license);
  return found?.text === undefined ? licenceIn(path, license) : found;
}

/** A library's name in the messages, with what asked for it. */
export const named = ({ name, neededBy }: { name: string; neededBy?: string }): string =>
  neededBy === undefined ? name : `${name} (which ${neededBy} needs)`;

/** How the file of a licence's text ends. */
const TEXT = ".LICENSE.txt";

/** The libraries' files and `libraries.json`, by their paths in the package. */
export function collect(made: readonly Made[]): Map<string, Uint8Array> {
  const owners = new Map<string, string>();
  const files = new Map<string, Uint8Array>();
  const list = made.map(({ name, version, modules, files: own, bytes = 0, licence }): Library => {
    if (modules.length === 0)
      throw new Refused(name, "it holds no module that a program could import");
    for (const module of modules) {
      const owner = owners.get(module);
      if (owner !== undefined)
        throw new Refused(name, `${owner} has the module ${module} too, and a name means one`);
      owners.set(module, name);
    }
    // A name may be a path, as Go's are; the number keeps apart two that differ only in what is replaced.
    const stem = name.replace(/[^\w.-]+/g, "-").replace(/^-+/, "");
    let place = `libraries/${stem}`;
    for (let n = 2; [...Object.keys(own), TEXT].some((end) => files.has(place + end)); n++)
      place = `libraries/${stem}-${n}`;
    const paths = Object.entries(own).map(([end, data]) => {
      files.set(place + end, typeof data === "string" ? Buffer.from(data) : data);
      return place + end;
    });
    const sum = (size: (data: Uint8Array) => number) =>
      paths.reduce((total, path) => total + size(files.get(path) as Uint8Array), 0);
    if (licence?.text !== undefined) files.set(place + TEXT, Buffer.from(licence.text));
    return {
      name,
      ...(version === undefined ? {} : { version }),
      modules,
      bytes: bytes + sum((data) => data.length),
      compressed: sum((data) => brotliCompressSync(data).length),
      files: paths,
      ...(licence?.name === undefined ? {} : { license: licence.name }),
      ...(licence?.text === undefined ? {} : { licenseText: place + TEXT }),
    };
  });
  files.set("libraries.json", Buffer.from(`${JSON.stringify(list)}\n`));
  return files;
}

const size = (bytes: number) =>
  bytes < 1e6 ? `${(bytes / 1e3).toFixed(1)} kB` : `${(bytes / 1e6).toFixed(1)} MB`;

/** What the build says of a library: its licence, unless it is the site's own, and its size. */
export function summary(library: Library, published: boolean, where: Where): string {
  const { name, version, bytes, compressed, modules, license, licenseText } = library;
  const licence = license ?? (licenseText ? `see ${licenseText}` : "not found");
  return [
    [name, version].filter(Boolean).join(" "),
    ...(published ? [`licence ${licence}`] : []),
    `${where === "to download" ? `${size(bytes)}, ${size(compressed)}` : size(bytes)} ${where}, ${modules.length === 1 ? "1 module" : `${modules.length} modules`}`,
  ].join(": ");
}

/** Whether a page's reader downloads the libraries, or they are on a remote. */
type Where = "to download" | "on the server";

/**
 * Builds the libraries the command line names; a refusal is its message and exit status 1. The
 * reader of a page downloads them, unless its engine is on a remote, `"on the server"`.
 */
export async function buildLibraries(
  make: (given: Given, more: string[]) => Made[] | Promise<Made[]>,
  where: Where = "to download",
): Promise<void> {
  const [from, out, ...more] = process.argv.slice(2);
  if (!from || !out) throw new Error("usage: libraries.ts <given.json> <out-dir> …");
  const given = JSON.parse(readFileSync(from, "utf8")) as Given;
  try {
    const made = await make(given, more);
    const files = collect(made);
    for (const [path, data] of files) {
      mkdirSync(dirname(join(out, path)), { recursive: true });
      writeFileSync(join(out, path), data);
    }
    const list = JSON.parse(String(files.get("libraries.json"))) as Library[];
    for (const [n, library] of list.entries())
      console.log(`${given.language}: ${summary(library, made[n]?.licence !== undefined, where)}`);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    console.error(`paidia: ${given.language}: ${error.message}`);
    process.exit(1);
  }
  // Also where a tool of the language still runs in this process.
  process.exit(0);
}
