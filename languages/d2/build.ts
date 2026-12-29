/**
 * Bundles the worker of the D2 package into one classic script, with TinyGo's glue out of `@d2lang/d2` in it.
 * It loads `d2.wasm`, which stands beside it. Run by modules/languages/d2.nix:
 *
 *   node languages/d2/build.ts <directory of @d2lang/d2> <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const [d2, out] = process.argv.slice(2);
if (!d2 || !out) throw new Error("usage: build.ts <d2> <out-dir>");

await build({
  configFile: false,
  logLevel: "warn",
  resolve: { preserveSymlinks: true, alias: { wasm_exec: join(d2, "dist/wasm/wasm_exec.js") } },
  build: {
    outDir: out,
    minify: false,
    target: "es2022",
    lib: {
      entry: join(import.meta.dirname, "server.ts"),
      formats: ["iife"],
      name: "d2",
      fileName: () => "server.js",
    },
  },
});
