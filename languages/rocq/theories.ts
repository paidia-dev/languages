/**
 * The Rocq theories a site adds (docs/plan.md L61), read and put in order for a compiler: the
 * browser package's (./libraries.ts) and the one on a remote (../rocq-server/libraries.ts).
 *
 * - **A published library** is a source tree whose `_CoqProject` says what its files are called
 *   (`-Q theories ExtLib`), or, without one, a theory's `dune` file.
 * - **A source** `Mine` is a directory of `.v` files, `From Mine Require Import Pair.`, or one
 *   file, `Require Import Mine.`
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { type Given, licenceOf, type Made, named, Refused, readText } from "../libraries-build.ts";
import type { Licence } from "../licences.ts";

/** A file to compile, by its logical name (`ExtLib.Core.Any`). */
interface Source {
  library: string;
  /** Its place in the library, for a message. */
  place: string;
  text: string;
}

/** What one library brings: its files, and the lines that name its directories. */
interface Theory {
  name: string;
  version?: string | undefined;
  licence?: Licence;
  sources: Map<string, Source>;
  project: string[];
}

const pathOf = (logical: string) => `${logical.replaceAll(".", "/")}.v`;

/** A theory in a `dune` file, and its name. */
const THEORY = /\((?:rocq|coq)\.theory\b[\s\S]*?\(name\s+([\w.']+)\s*\)/g;

/** The words of a `_CoqProject`, without its comments. */
const words = (text: string) =>
  [...text.replace(/^\s*#.*$/gm, "").matchAll(/"([^"]*)"|'([^']*)'|\S+/g)].map(
    ([whole, a, b]) => a ?? b ?? whole,
  );

/** Reads a published library as its `_CoqProject` describes it; `plugins` says why it has none. */
function published(library: Given["libraries"][number], plugins: string): Theory {
  const name = named(library);
  const root = library.path;
  const plugin = readdirSync(root, { recursive: true, encoding: "utf8" }).find((f) =>
    /\.(mlg|mlpack|mllib)$/.test(f),
  );
  if (plugin !== undefined)
    throw new Refused(name, `it has an OCaml plugin (${plugin}), ${plugins}`);
  const roots: { flag: string; dir: string; logical: string }[] = [];
  const listed = new Set<string>();
  const project = join(root, "_CoqProject");
  if (!existsSync(project))
    for (const file of readdirSync(root, { recursive: true, encoding: "utf8" }).sort())
      if (basename(file) === "dune")
        for (const [, theory = ""] of readText(name, join(root, file)).matchAll(THEORY))
          roots.push({ flag: "-R", dir: dirname(file), logical: theory });
  const list = existsSync(project) ? words(readText(name, project)) : [];
  for (let i = 0; i < list.length; i++) {
    const word = list[i] ?? "";
    if (word === "-Q" || word === "-R")
      roots.push({ flag: word, dir: join(list[++i] ?? "", "."), logical: list[++i] ?? "" });
    else if (word === "-arg") {
      const arg = list[++i] ?? "";
      // Which warnings are shown changes nothing; other options may change what a file means.
      if (arg === "-w") i += list[i + 1] === "-arg" ? 2 : 0;
      else if (!/^-w\s/.test(arg))
        throw new Refused(name, `its _CoqProject asks for ${arg}, which this Rocq is not run with`);
    } else if (word.endsWith(".v")) listed.add(join(word, "."));
  }
  if (roots.length === 0)
    throw new Refused(
      name,
      "no _CoqProject (-Q or -R) and no theory of a dune file says what its files are called: its directory of .v files can be one of the `sources'",
    );
  const files = listed.size > 0 ? [...listed] : filesUnder(root);
  const sources = new Map<string, Source>();
  for (const file of files) {
    // The nearest directory names it.
    const at = roots
      .filter(({ dir }) => dir === "." || file.startsWith(`${dir}/`))
      .sort((a, b) => b.dir.length - a.dir.length)[0];
    if (at === undefined) continue;
    const inside = at.dir === "." ? file : relative(at.dir, file);
    const logical = [at.logical, ...inside.slice(0, -2).split("/")].filter(Boolean).join(".");
    if (!existsSync(join(root, file)))
      throw new Refused(name, `its _CoqProject lists ${file}, which is not there`);
    sources.set(logical, { library: name, place: file, text: readText(name, join(root, file)) });
  }
  return {
    // A source tree has no name but its place: what its files are called says it.
    name: name.startsWith("/") ? (roots[0]?.logical ?? name) : name,
    version: library.version,
    licence: licenceOf(library),
    sources,
    project: roots.map(({ flag, logical }) => line(flag, logical)),
  };
}

const filesUnder = (dir: string) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".v"))
    .sort();

const line = (flag: string, logical: string) =>
  `${flag} ${logical === "" ? "." : logical.replaceAll(".", "/")} "${logical}"`;

/** A source of the site's: `modules` has its files by `Mine/Pair`. */
function own({ name, modules = {} }: Given["sources"][number]): Theory {
  const files = Object.entries(modules);
  const sources = new Map(
    files.map(([module, path]) => [
      module.replaceAll("/", "."),
      { library: name, place: `${module}.v`, text: readText(name, path) },
    ]),
  );
  for (const logical of sources.keys())
    for (const part of logical.split("."))
      if (!/^\p{L}[\p{L}\p{N}_']*$/u.test(part))
        throw new Refused(name, `${part} cannot be a name in Rocq`);
  return { name, sources, project: [line("-R", modules[name] === undefined ? name : "")] };
}

/** A program without its comments and the text of its strings. */
function code(text: string): string {
  let out = "";
  let depth = 0;
  for (const [token] of text.matchAll(/\(\*|\*\)|"(?:[^"]|"")*"|[^("*]+|[\s\S]/g)) {
    if (token === "(*") depth++;
    else if (token === "*)" && depth > 0) depth--;
    else if (depth === 0) out += token.startsWith('"') ? '""' : token;
  }
  return out;
}

/** What a file requires of `all`, by the endings that its names may have. */
function requires(text: string, all: readonly string[]): string[] {
  const found = new Set<string>();
  const sentences = code(text).matchAll(
    /(?:\bFrom\s+([\p{L}\p{N}_'.]+?)\s+)?\bRequire\s+(?:(?:Import|Export)\s+)?([\s\S]*?)\.(?=\s|$)/gu,
  );
  for (const [, from, names = ""] of sentences)
    for (const name of names
      .replace(/-?\([^)]*\)/g, " ")
      .split(/\s+/)
      .filter(Boolean))
      for (const module of all)
        if (
          from === undefined
            ? module === name || module.endsWith(`.${name}`)
            : module === `${from}.${name}` ||
              (module.startsWith(`${from}.`) && module.endsWith(`.${name}`))
        )
          found.add(module);
  return [...found];
}

/** The files in an order in which each comes after those it requires. */
function ordered(files: ReadonlyMap<string, Source>): string[] {
  const all = [...files.keys()];
  const order: string[] = [];
  const seen = new Set<string>();
  const visit = (module: string) => {
    if (seen.has(module)) return;
    seen.add(module);
    for (const next of requires(files.get(module)?.text ?? "", all)) visit(next);
    order.push(module);
  };
  all.forEach(visit);
  return order;
}

/** What a compiler gets: a directory with every file by its logical name, `ExtLib/Core/Any.v`. */
interface Work {
  dir: string;
  /** The options that name its directories, as in a `_CoqProject`. */
  project: string[];
  /** The files, each after those it requires. */
  files: string[];
}

/**
 * Compiles the theories with `compile`, which writes each `.vo` beside its file and gives what it
 * says of an error, `<file>:<line>:<column>: <message>`. `files` gives what the package holds of a
 * library, by its `.vo` files.
 */
export function makeTheories(
  { libraries, sources }: Given,
  {
    plugins,
    compile,
    files: hold,
  }: {
    plugins: string;
    compile: (work: Work) => string | undefined;
    files: (compiled: [path: string, data: Uint8Array][]) => Made["files"];
  },
): Made[] {
  const theories = [...libraries.map((l) => published(l, plugins)), ...sources.map(own)];
  const files = new Map(theories.flatMap((theory) => [...theory.sources]));
  if (files.size === 0) return [];
  const dir = mkdtempSync(join(tmpdir(), "rocq-"));
  for (const [logical, { text }] of files) {
    const path = join(dir, pathOf(logical));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  const byPath = new Map(ordered(files).map((logical) => [pathOf(logical), logical]));
  const project = theories.flatMap((t) => t.project);
  const said = compile({ dir, project, files: [...byPath.keys()] });
  if (said !== undefined) {
    const [, path = "", rest = ""] = /^(.*?\.v):([\s\S]*)/.exec(said) ?? [];
    const source = files.get(byPath.get(path) ?? "");
    if (source === undefined) throw new Error(said);
    throw new Refused(source.library, `${source.place}:${rest.trim()}`);
  }
  return theories.map(
    ({ name, version, licence, sources: own }): Made => ({
      name,
      version,
      licence,
      modules: [...own.keys()],
      files: hold(
        [...own.keys()].map((logical) => {
          const path = `${pathOf(logical)}o`;
          return [path, readFileSync(join(dir, path))];
        }),
      ),
    }),
  );
}
