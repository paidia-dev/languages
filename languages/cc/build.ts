/**
 * Bundles the workers of the C and C++ packages, each into one classic script (`run.js`, and for
 * the editor `clangd.js` or `lsp.js`) with everything it imports: a worker's files are only what
 * the package lists, so it cannot import its neighbours. Both packages have the same. Run by
 * modules/languages/cc.nix.
 *
 *   node languages/cc/build.ts <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const out = process.argv[2];
if (!out) throw new Error("usage: build.ts <out-dir>");

for (const name of ["clangd", "lsp", "run"]) {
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
        name: `cc_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}
