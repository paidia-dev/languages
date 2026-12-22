/**
 * Bundles the three scripts of the MiniZinc package, each into one classic script with everything it
 * imports: the two workers of the package (`lsp.js`, `run.js`), and `solver.js`, the worker that
 * `run.js` starts for each run (../command.ts). `minizinc.wasm` is not bundled; Emscripten's glue for
 * it is. It also writes MiniZinc's library as the workers read it: `library.json`, each file's text
 * by its path, and `library-docs.json`, what its sources say of each function (library.ts). Run by
 * modules/languages/minizinc.nix.
 *
 *   node languages/minizinc/build.ts <out-dir> <glue.js> <share/minizinc>
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { build } from "vite";
import { readLibrary } from "./library.ts";

const [out, glue, share] = process.argv.slice(2);
if (!out || !glue || !share)
  throw new Error("usage: build.ts <out-dir> <glue.js> <share/minizinc>");

for (const name of ["lsp", "run", "solver"]) {
  await build({
    configFile: false,
    resolve: { preserveSymlinks: true, alias: { "minizinc-glue": glue } },
    logLevel: "warn",
    build: {
      outDir: out,
      emptyOutDir: false,
      minify: true,
      target: "es2022",
      lib: {
        entry: join(import.meta.dirname, `${name}.ts`),
        formats: ["iife"],
        name: `minizinc_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}

/** Where MiniZinc looks for its library in a browser. */
const FOLDER = "/usr/share/minizinc";
const library: Record<string, string> = {
  // The solver of a run that names none, as in MiniZinc's own releases.
  [`${FOLDER}/Preferences.json`]: JSON.stringify({
    tagDefaults: [["", "org.minizinc.gecode_presolver"]],
    solverDefaults: [
      ["org.minizinc.gecode_presolver", "--backend-flags", "--allow-unbounded-vars"],
    ],
  }),
};
/** The standard library alone, by the path a model includes. */
const standard: Record<string, string> = {};
const paths = readdirSync(share, { recursive: true, withFileTypes: true })
  .filter((file) => file.isFile())
  .map((file) => relative(share, join(file.parentPath, file.name)))
  .sort();
for (const path of paths) {
  const text = readFileSync(join(share, path), "utf8");
  library[`${FOLDER}/${path}`] = text;
  if (path.startsWith("std/")) standard[path.slice("std/".length)] = text;
}
writeFileSync(join(out, "library.json"), JSON.stringify(library));
writeFileSync(join(out, "library-docs.json"), JSON.stringify(readLibrary(standard)));
