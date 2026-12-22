/**
 * Bundles the Abella worker (./worker.ts, with `serve` from @paidia/worker) into one classic
 * script, `<out-dir>/worker.js`: a worker's files are only what the package lists. The prover is
 * not bundled: the worker loads its script from the package. Run by modules/languages/abella.nix.
 *
 *   node languages/abella/build.ts <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const out = process.argv[2];
if (!out) throw new Error("usage: build.ts <out-dir>");

await build({
  configFile: false,
  resolve: { preserveSymlinks: true },
  logLevel: "warn",
  build: {
    outDir: out,
    emptyOutDir: true,
    minify: true,
    target: "es2022",
    lib: {
      entry: join(import.meta.dirname, "worker.ts"),
      formats: ["iife"],
      name: "playgroundAbellaWorker",
      fileName: () => "worker.js",
    },
  },
});
