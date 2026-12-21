/**
 * Bundles the shell package's two workers, each into one classic script (`lsp.js`, `run.js`)
 * with everything it imports. wasm-bindgen's glue (`--target no-modules`) goes before the run
 * worker, wrapped in a function so that each run makes a copy of it (engine.ts). Run by
 * modules/languages/shell.nix, with the WASI shim linked into languages/shell/node_modules.
 *
 *   node languages/shell/build.ts <out-dir> <shell_engine.js>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "vite";

const [out, glue] = process.argv.slice(2);
if (!out || !glue) throw new Error("usage: build.ts <out-dir> <shell_engine.js>");

for (const name of ["lsp", "run"]) {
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
        entry: join(import.meta.dirname, `${name}.ts`),
        formats: ["iife"],
        name: `shell_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}
const run = join(out, "run.js");
writeFileSync(
  run,
  `function shellGlue(queueMicrotask, setTimeout) {\n${readFileSync(glue, "utf8")}\nreturn wasm_bindgen;\n}\n${readFileSync(run, "utf8")}`,
);
