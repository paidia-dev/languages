/**
 * Makes the site's libraries for the Fortran package (docs/plan.md L61): the modules of published
 * ones and of the site's own, compiled by the package's own Flang. One that Flang cannot compile
 * stops the build. Run by modules/languages/fortran.nix:
 *
 *   node languages/fortran/libraries.ts <given.json> <out-dir> <flang.wasm> <library.tar>
 *
 * A library is a directory of Fortran, of which `src` is taken where there is one, as Fortran's
 * package manager has it, or a file. A file with a main program is none of a library's.
 */
import { globSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { buildLibraries, licenceOf, Refused } from "../libraries-build.ts";
import { pack } from "../pack.ts";
import { CHECKED, Compiler } from "./compiler.ts";
import { inOrder, modulesIn } from "./order.ts";
import { codeOf, paths } from "./scope.ts";

const read = (path: string) => new Uint8Array(readFileSync(path));
const EXTENSION = /^\.(?:f|for|ftn|f77|f90|f95|f03|f08|f18|f23)$/i;
/** What a file includes. */
const INCLUDED = /^\.(?:inc|h|fi)$/i;
const PROGRAM = /^\s*program\s+\w+\s*$/im;

interface File {
  library: string;
  /** Its place in Flang's file system: the extension says whether its form is the fixed one. */
  name: string;
  text: string;
}

/** The files of a library, and those they include, which go beside them. */
function filesOf(library: string, path: string, add: Compiler["add"]): File[] {
  // The name of a file in the store starts with its hash.
  if (!statSync(path).isDirectory())
    return [
      {
        library,
        name: basename(path).replace(/^[0-9a-z]{32}-/, ""),
        text: readFileSync(path, "utf8"),
      },
    ];
  const all = globSync("**/*", { cwd: path }).sort();
  const taken = all.some((file) => file.startsWith("src/") && EXTENSION.test(extname(file)))
    ? all.filter((file) => file.startsWith("src/"))
    : all;
  for (const file of taken.filter((file) => INCLUDED.test(extname(file))))
    add(`${library}/${file}`, read(join(path, file)));
  return taken
    .filter((file) => EXTENSION.test(extname(file)))
    .map((file) => ({
      library,
      name: `${library}/${file}`,
      text: readFileSync(join(path, file), "utf8"),
    }))
    .filter(({ text }) => !PROGRAM.test(text.split("\n").map(codeOf).join("\n")));
}

await buildLibraries(async ({ libraries, sources }, [flang, library]) => {
  if (!flang || !library) throw new Error("usage: libraries.ts <given> <out> <flang> <library>");
  const compiler = new Compiler(await WebAssembly.compile(read(flang)), read(library));
  const all = [
    ...libraries.map((l) => ({ ...l, licence: licenceOf(l) })),
    ...sources.map(({ name, path = "" }) => ({
      name,
      path,
      version: undefined,
      licence: undefined,
    })),
  ];
  const files = all.flatMap(({ name, path }) =>
    filesOf(name, path, (at, data) => compiler.add(at, data)),
  );
  const made = new Map<string, [path: string, data: Uint8Array][]>(
    all.map(({ name }) => [name, []]),
  );
  for (const { library, name, text } of inOrder(files)) {
    const { ok, stderr } = await compiler.flang(
      { text },
      ["-cpp", "-w", "-O2", ...CHECKED, "-emit-obj", "-o", "module.o"],
      name,
    );
    const object = compiler.output("module.o");
    if (!ok || !object)
      throw new Refused(library, `Flang does not compile ${name}:\n${stderr.trim()}`);
    const own = made.get(library) ?? [];
    for (const module of compiler.modules()) {
      own.push(module);
      compiler.add(`libraries/${module[0]}`, module[1]);
    }
    own.push([`${library}-${own.length}.o`.replaceAll("/", "-"), object.slice()]);
  }
  return all.map(({ name, version, licence }) => {
    const own = files.filter((file) => file.library === name);
    const modules = own.flatMap(modulesIn);
    // Without modules a program calls the procedures by their names.
    const procedures = own.flatMap(({ text }) => paths(text).flatMap((path) => path.slice(0, 1)));
    return {
      name,
      version,
      modules: modules.length > 0 ? modules : [...new Set(procedures)],
      licence,
      files: { ".pack": pack(made.get(name) ?? []) },
    };
  });
});
