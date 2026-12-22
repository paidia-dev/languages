/**
 * Bundles the Rzk package's two workers, each into one classic script (`check.js`, `lsp.js`) with
 * everything it imports. Run by modules/languages/rzk.nix, which links the WASI shim and the glue
 * of rzk.wasm into languages/rzk/node_modules.
 *
 *   node languages/rzk/build.ts <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const out = process.argv[2];
if (!out) throw new Error("usage: build.ts <out-dir>");

for (const name of ["check", "lsp"])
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
        name: `rzk_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
