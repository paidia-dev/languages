/**
 * Bundles the two workers of the egglog package, each into one classic script (`lsp.js`,
 * `run.js`) that starts with wasm-bindgen's glue as the function `makeGlue` (engine.ts): the
 * glue holds one instance, and calling the function again makes room for another. The module
 * itself is not bundled: both workers load it from the package's files. Run by
 * modules/languages/egglog.nix.
 *
 *   node languages/egglog/build.ts <glue.js> <version> <out-dir>
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "vite";

const [glue, version, out] = process.argv.slice(2);
if (!glue || !version || !out) throw new Error("usage: build.ts <glue.js> <version> <out-dir>");
const banner = `function makeGlue() {\n${await readFile(glue, "utf8")}\nreturn wasm_bindgen;\n}`;

for (const name of ["lsp", "run"]) {
  await build({
    configFile: false,
    resolve: { preserveSymlinks: true },
    logLevel: "warn",
    define: { __EGGLOG_VERSION__: JSON.stringify(version) },
    build: {
      outDir: out,
      emptyOutDir: false,
      minify: false,
      target: "es2022",
      lib: {
        entry: join(import.meta.dirname, `${name}.ts`),
        formats: ["iife"],
        name: `egglog_${name}`,
        fileName: () => `${name}.js`,
      },
      rollupOptions: { output: { banner } },
    },
  });
}
