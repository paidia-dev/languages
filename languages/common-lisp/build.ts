/**
 * Bundles the workers of the Common Lisp package, each into one classic script: `lsp.js`,
 * `run.js`, and `program.js`, which the run worker starts for each program. ECL is not bundled:
 * the workers load it from the package's files. Run by modules/languages/common-lisp.nix.
 *
 *   node languages/common-lisp/build.ts <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const [out] = process.argv.slice(2);
if (!out) throw new Error("usage: build.ts <out-dir>");

for (const name of ["lsp", "run", "program"]) {
  await build({
    configFile: false,
    resolve: { preserveSymlinks: true },
    logLevel: "warn",
    build: {
      outDir: out,
      emptyOutDir: false,
      minify: false,
      target: "es2022",
      lib: {
        entry: join(import.meta.dirname, `${name}.ts`),
        formats: ["iife"],
        name: `common_lisp_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}
