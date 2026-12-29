/**
 * Bundles the worker of the ink package, with inkjs, into one classic script. Run by
 * modules/languages/ink.nix, which puts it into `node_modules` beside this file.
 *
 *   node languages/ink/build.ts <version of inkjs> <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const [version, out] = process.argv.slice(2);
if (!version || !out) throw new Error("usage: build.ts <version> <out-dir>");

await build({
  configFile: false,
  logLevel: "warn",
  define: { __INKJS_VERSION__: JSON.stringify(version) },
  build: {
    outDir: out,
    emptyOutDir: false,
    minify: false,
    target: "es2022",
    lib: {
      entry: join(import.meta.dirname, "worker.ts"),
      formats: ["iife"],
      name: "ink",
      fileName: () => "worker.js",
    },
  },
});
