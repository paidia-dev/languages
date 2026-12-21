/**
 * Bundles the two workers of the jq package, each into one classic script
 * (`lsp.js`, `run.js`) with everything it imports. `jq.wasm` and
 * `functions.json` are not bundled: the workers load them from the package's
 * files. Run by modules/languages/jq.nix.
 *
 *   node languages/jq/build.ts <out-dir>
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
        name: `jq_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}
