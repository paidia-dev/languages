/**
 * Bundles the worker of the Cedar package into one classic script, which starts with wasm-bindgen's glue
 * as the function `makeGlue` (engine.ts). The module is not bundled: the worker loads it from the package's
 * files. Run by modules/languages/cedar.nix.
 *
 *   node languages/cedar/build.ts <glue.js> <out-dir>
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "vite";

const [glue, out] = process.argv.slice(2);
if (!glue || !out) throw new Error("usage: build.ts <glue.js> <out-dir>");
const banner = `function makeGlue() {\n${await readFile(glue, "utf8")}\nreturn wasm_bindgen;\n}`;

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
      name: "cedar",
      fileName: () => "worker.js",
    },
    rollupOptions: { output: { banner } },
  },
});
