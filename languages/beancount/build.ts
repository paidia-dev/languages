/**
 * Bundles the worker of the Beancount package, with the bindings of rustledger, into one classic script. Run by
 * modules/languages/beancount.nix, which puts rustledger into `node_modules` beside this file.
 *
 *   node languages/beancount/build.ts <out-dir>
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
      name: "beancount",
      fileName: () => "worker.js",
    },
  },
});
