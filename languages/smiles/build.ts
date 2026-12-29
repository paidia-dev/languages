/**
 * Bundles the worker of the package for molecules into one classic script. RDKit is not bundled: the worker
 * loads it from the package's files. Run by modules/languages/smiles.nix.
 *
 *   node languages/smiles/build.ts <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const [out] = process.argv.slice(2);
if (!out) throw new Error("usage: build.ts <out-dir>");

await build({
  configFile: false,
  logLevel: "warn",
  build: {
    outDir: out,
    emptyOutDir: false,
    minify: false,
    target: "es2022",
    lib: {
      entry: join(import.meta.dirname, "worker.ts"),
      formats: ["iife"],
      name: "smiles",
      fileName: () => "worker.js",
    },
  },
});
