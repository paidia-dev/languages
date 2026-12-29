/**
 * Bundles the worker of the English package into one classic script, after wasm-bindgen's glue of Harper.
 * The module itself is not in it: the worker loads that from the package's files. Run by
 * modules/languages/english.nix.
 *
 *   node languages/english/build.ts <version of Harper> <glue.js> <out-dir>
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "vite";

const [version, glue, out] = process.argv.slice(2);
if (!version || !glue || !out) throw new Error("usage: build.ts <version> <glue.js> <out-dir>");

await build({
  configFile: false,
  logLevel: "warn",
  define: { __HARPER_VERSION__: JSON.stringify(version) },
  build: {
    outDir: out,
    emptyOutDir: false,
    minify: false,
    target: "es2022",
    lib: {
      entry: join(import.meta.dirname, "worker.ts"),
      formats: ["iife"],
      name: "english",
      fileName: () => "worker.js",
    },
    rollupOptions: { output: { banner: await readFile(glue, "utf8") } },
  },
});
