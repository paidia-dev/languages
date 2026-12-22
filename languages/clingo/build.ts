/**
 * Bundles the three scripts of the Clingo package, each into one classic script with everything it
 * imports: the two workers of the package (`lsp.js`, `run.js`), and `solver.js`, the worker that
 * `run.js` starts for each run (../command.ts). `clingo.wasm` is not bundled; Emscripten's glue for
 * it is. Run by modules/languages/clingo.nix.
 *
 *   node languages/clingo/build.ts <out-dir> <glue.js>
 */
import { join } from "node:path";
import { build } from "vite";

const [out, glue] = process.argv.slice(2);
if (!out || !glue) throw new Error("usage: build.ts <out-dir> <glue.js>");

for (const name of ["lsp", "run", "solver"]) {
  await build({
    configFile: false,
    resolve: { preserveSymlinks: true, alias: { "clingo-glue": glue } },
    logLevel: "warn",
    build: {
      outDir: out,
      emptyOutDir: false,
      minify: true,
      target: "es2022",
      lib: {
        entry: join(import.meta.dirname, `${name}.ts`),
        formats: ["iife"],
        name: `clingo_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}
