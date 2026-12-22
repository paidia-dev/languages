/**
 * Bundles the two workers that both x86-64 packages share, each into one classic
 * script (`lsp.js`, `run.js`) with everything it imports. `nasm.js` and
 * `blink.js` are not bundled: load.ts loads them with `importScripts`. Run by
 * modules/languages/x86-64.nix.
 *
 *   node languages/x86-64/build.ts <out-dir>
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
        name: `x86_64_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}
