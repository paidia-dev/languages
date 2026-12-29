/**
 * Bundles the worker of the chess package, with chess.js and doken, into one classic script. Run by
 * modules/languages/chess.nix, which puts the two into `node_modules` beside this file.
 *
 *   node languages/chess/build.ts <chess.js's version> <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const [version, out] = process.argv.slice(2);
if (!version || !out) throw new Error("usage: build.ts <version> <out-dir>");

await build({
  configFile: false,
  logLevel: "warn",
  define: { __CHESS_VERSION__: JSON.stringify(version) },
  build: {
    outDir: out,
    emptyOutDir: false,
    minify: false,
    target: "es2022",
    lib: {
      entry: join(import.meta.dirname, "worker.ts"),
      formats: ["iife"],
      name: "chess",
      fileName: () => "worker.js",
    },
  },
});
