/**
 * A site's libraries for Lean on a remote (docs/plan.md L62):
 *
 *   node languages/lean/libraries.ts <given.json> <out-dir> <lean>
 *
 * - **A published package** is built, as those of nixpkgs' `leanPackages` are, by the Lean that runs
 *   there: its `.olean` files stay in it (`BUILT`), and here is only what the list says of it.
 * - **The site's own code** is compiled here by that Lean, into `libraries/<name>/`, a directory
 *   for `LEAN_PATH` (./remote.ts). `LEAN_PATH` as it is given has what it may import.
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import {
  buildLibraries,
  type Given,
  licenceOf,
  type Made,
  named,
  readText,
  Refused,
} from "../libraries-build.ts";

/** Where Lake puts a package's compiled modules. */
const BUILT = ".lake/build/lib/lean";

/** `a/b.olean` is the module `a.b`. */
const moduleOf = (path: string) => path.replace(/\.\w+$/, "").replaceAll("/", ".");

/** A module's name in an `import`: a part that is no identifier in guillemets. */
const written = (module: string) =>
  module
    .split(".")
    .map((part) => (/^[\p{L}_][\p{L}\p{N}_'!?]*$/u.test(part) ? part : `«${part}»`))
    .join(".");

/** Lean's first error for a file, with its place, or undefined. */
function firstError(lean: string, args: string[], cwd: string, input = ""): string | undefined {
  const { status, stdout, stderr } = spawnSync(lean, ["--json", ...args], {
    cwd,
    input,
    encoding: "utf8",
  });
  if (status === 0) return undefined;
  for (const line of stdout.split("\n").filter(Boolean)) {
    const { severity, pos, data } = JSON.parse(line) as {
      severity: string;
      pos: { line: number; column: number };
      data: string;
    };
    if (severity === "error") return `${pos.line}:${pos.column + 1}: ${data}`;
  }
  return stderr.trim() || `lean ended with status ${status}`;
}

function published(library: Given["libraries"][number], lean: string): Made {
  const root = join(library.path, BUILT);
  if (!existsSync(root))
    throw new Refused(
      named(library),
      `it has no ${BUILT}: give a package that leanPackages.buildLakePackage makes`,
    );
  const files = readdirSync(root, { recursive: true, encoding: "utf8" });
  const compiled = files.filter((file) => file.endsWith(".olean"));
  // What a program mostly imports: `Cli`, not each of the modules in it.
  const top = compiled.filter((file) => !file.includes("/"));
  const modules = (top.length > 0 ? top : compiled).map(moduleOf).sort();
  const imports = modules.map((module) => `import ${written(module)}\n`).join("");
  const error = firstError(lean, ["--stdin"], library.path, imports);
  if (error !== undefined) throw new Refused(named(library), error.replace(/^\d+:\d+: /, ""));
  return {
    name: library.name,
    version: library.version,
    licence: licenceOf(library),
    modules,
    bytes: files.reduce((sum, file) => {
      const stat = statSync(join(root, file));
      return sum + (stat.isFile() ? stat.size : 0);
    }, 0),
    files: {},
  };
}

/** The modules that a file imports. */
const importsOf = (text: string): string[] =>
  [...text.matchAll(/^\s*(?:(?:public|private|meta)\s+)*import\s+(?:all\s+)?([^\s-]+)/gm)].map(
    ([, name = ""]) => name.replace(/[«»]/g, ""),
  );

function compiled(sources: Given["sources"], lean: string): Made[] {
  const work = mkdtempSync(join(tmpdir(), "lean-"));
  const modules = new Map<string, { library: string; path: string; text: string }>();
  for (const { name, modules: own = {} } of sources)
    for (const [module, file] of Object.entries(own)) {
      const text = readText(name, file);
      modules.set(moduleOf(`${module}.lean`), { library: name, path: `${module}.lean`, text });
      mkdirSync(dirname(join(work, "src", module)), { recursive: true });
      writeFileSync(join(work, "src", `${module}.lean`), text);
    }
  const out = (library: string) => join(work, "out", library);
  process.env["LEAN_PATH"] = [process.env["LEAN_PATH"], ...sources.map(({ name }) => out(name))]
    .filter(Boolean)
    .join(":");
  const begun = new Set<string>();
  const compile = (module: string, before: readonly string[]) => {
    const found = modules.get(module);
    if (!found) return;
    const { library, path, text } = found;
    if (before.includes(module))
      throw new Refused(library, `${path} imports itself, by ${[...before, module].join(", ")}`);
    if (begun.has(module)) return;
    begun.add(module);
    for (const needed of importsOf(text)) compile(needed, [...before, module]);
    const olean = join(out(library), path.replace(/\.lean$/, ".olean"));
    mkdirSync(dirname(olean), { recursive: true });
    const args = ["-R", ".", "-o", olean, "-i", olean.replace(/\.olean$/, ".ilean"), path];
    const error = firstError(lean, args, join(work, "src"));
    if (error !== undefined) throw new Refused(library, `${path}:${error}`);
  };
  for (const module of modules.keys()) compile(module, []);
  return sources.map(({ name }) => {
    const paths = readdirSync(out(name), { recursive: true, encoding: "utf8" })
      .filter((path) => statSync(join(out(name), path)).isFile())
      .sort();
    return {
      name,
      modules: paths.filter((path) => path.endsWith(".olean")).map(moduleOf),
      files: Object.fromEntries(
        paths.map((path) => [`/${path}`, readFileSync(join(out(name), path))]),
      ),
    };
  });
}

await buildLibraries(
  ({ libraries, sources }, [lean = ""]) => [
    ...libraries.map((library) => published(library, lean)),
    ...compiled(sources, lean),
  ],
  "on the server",
);
