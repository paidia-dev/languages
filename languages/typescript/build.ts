/**
 * Bundles the two workers of the JavaScript and TypeScript packages, each into
 * one classic script (`lsp.js`, `run.js`) with everything it imports: a
 * worker's files are only what the package lists, so it cannot import its
 * neighbours. TypeScript itself is not bundled: both load `typescript.js`
 * with `importScripts`. Run by modules/languages/typescript.nix.
 *
 *   node languages/typescript/build.ts <out-dir>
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
        name: `typescript_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}
