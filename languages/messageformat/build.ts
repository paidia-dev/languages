/**
 * Bundles the worker of the package `messageformat`, with the library of that name, into one classic script. Run
 * by modules/languages/messageformat.nix, which puts the library into `node_modules` beside this file.
 *
 *   node languages/messageformat/build.ts <the library's version> <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const [version, out] = process.argv.slice(2);
if (!version || !out) throw new Error("usage: build.ts <version> <out-dir>");

await build({
  configFile: false,
  logLevel: "warn",
  define: { __VERSION__: JSON.stringify(version) },
  build: {
    outDir: out,
    emptyOutDir: false,
    minify: false,
    target: "es2022",
    lib: {
      entry: join(import.meta.dirname, "worker.ts"),
      formats: ["iife"],
      name: "messageformat",
      fileName: () => "worker.js",
    },
  },
});
