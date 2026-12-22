/**
 * Bundles the Twelf package's workers, each into one classic script with everything it imports:
 * `check.js`, `signature.js`, which it starts for each run, and `lsp.js`. Run by
 * modules/languages/twelf.nix, which links the WASI shim into languages/twelf/node_modules.
 *
 *   node languages/twelf/build.ts <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const out = process.argv[2];
if (!out) throw new Error("usage: build.ts <out-dir>");

for (const name of ["check", "signature", "lsp"])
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
        name: `twelf_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
