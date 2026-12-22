/**
 * Bundles the workers of the Idris 2 package, each into one classic script with everything it
 * imports: `lsp.js`, `run.js`, and `program.js`, the start of the worker that runs the reader's
 * program (./execute.ts). `chez.js` and the compiler's files are not bundled: the workers load
 * them from the package. Run by modules/languages/idris2.nix.
 *
 *   node languages/idris2/build.ts <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const out = process.argv[2];
if (!out) throw new Error("usage: build.ts <out-dir>");

for (const [name, entry] of [
  ["lsp", "lsp.ts"],
  ["run", "run.ts"],
  ["program", "program-worker.ts"],
] as const) {
  await build({
    configFile: false,
    resolve: { preserveSymlinks: true },
    logLevel: "warn",
    build: {
      outDir: out,
      emptyOutDir: false,
      minify: name === "program",
      target: "es2022",
      lib: {
        entry: join(import.meta.dirname, entry),
        formats: ["iife"],
        name: `idris2_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}
