/**
 * Bundles the three scripts of the Nix package, each into one classic script with everything it
 * imports: the two workers of the package (`lsp.js`, `run.js`), and `evaluator.js`, the worker that
 * `run.js` starts for each evaluation (../command.ts). The WebAssembly modules are not bundled;
 * Emscripten's glue for one of them is, and the WASI shim for the others. Run by
 * modules/languages/nix.nix.
 *
 *   node languages/nix/build.ts <out-dir> <nix.js> <browser_wasi_shim>
 */
import { join } from "node:path";
import { build } from "vite";

const [out, glue, shim] = process.argv.slice(2);
if (!out || !glue || !shim) throw new Error("usage: build.ts <out-dir> <nix.js> <shim>");

for (const name of ["lsp", "run", "evaluator"]) {
  await build({
    configFile: false,
    resolve: {
      preserveSymlinks: true,
      alias: { "nix-glue": glue, "@bjorn3/browser_wasi_shim": shim },
    },
    logLevel: "warn",
    build: {
      outDir: out,
      emptyOutDir: false,
      minify: true,
      target: "es2022",
      lib: {
        entry: join(import.meta.dirname, `${name}.ts`),
        formats: ["iife"],
        name: `nix_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}
