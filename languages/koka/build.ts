/**
 * Bundles the Koka package's two workers, each into one module file
 * (`compiler.js`, `lsp.js`) with everything it imports: a worker's files are
 * only what the package lists, so it cannot import its neighbours. Run by
 * modules/languages/koka.nix, with the WASI shim linked into
 * languages/koka/node_modules.
 *
 *   node languages/koka/build.ts <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const out = process.argv[2];
if (!out) throw new Error("usage: build.ts <out-dir>");

for (const [name, entry] of [
  ["compiler", "compiler.ts"],
  ["lsp", "lsp.ts"],
] as const) {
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
        entry: join(import.meta.dirname, entry),
        formats: ["iife"],
        name: `koka_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}
