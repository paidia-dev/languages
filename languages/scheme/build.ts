/**
 * Bundles the two workers of the Scheme package, each into one classic script
 * (`lsp.js`, `run.js`) with everything it imports, and `driver.scm` into both
 * as text: a worker's files are only what the package lists, so it cannot
 * import its neighbours. Chibi itself is not bundled: both workers load it
 * from the package's files. Run by modules/languages/scheme.nix.
 *
 *   node languages/scheme/build.ts <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const out = process.argv[2];
if (!out) throw new Error("usage: build.ts <out-dir>");

for (const name of ["lsp", "run"]) {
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
        name: `scheme_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}
