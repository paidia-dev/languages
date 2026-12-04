/**
 * Bundles the Rocq package's worker into one classic script (`worker.js`): a
 * module worker made from a blob: URL does not start in Chromium inside the
 * frame's opaque origin. Run by modules/languages/rocq.nix.
 *
 *   node languages/rocq/build.ts <out-dir>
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
    emptyOutDir: false,
    minify: false,
    target: "es2022",
    lib: {
      entry: join(import.meta.dirname, "worker.ts"),
      formats: ["iife"],
      name: "rocq_worker",
      fileName: () => "worker.js",
    },
  },
});
