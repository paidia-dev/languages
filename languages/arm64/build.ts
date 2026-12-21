/**
 * Bundles the two workers of the ARM package, each into one classic script
 * (`lsp.js`, `run.js`) with everything it imports. `asim.js` is not bundled:
 * `run.js` loads it with `importScripts`. Run by modules/languages/arm64.nix.
 *
 *   node languages/arm64/build.ts <out-dir>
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
        name: `arm64_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}
