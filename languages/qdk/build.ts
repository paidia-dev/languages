/**
 * Bundles the two workers of OpenQASM and Q#, each into one classic script (`lsp.js`, `run.js`) that
 * starts with the kit's glue as the function `makeKit` (engine.ts): the glue holds one instance of the
 * module, and a run needs a new one. The module itself is not bundled. Run by modules/languages/qdk.nix,
 * which puts `qsharp-lang` into `node_modules` beside this file.
 *
 *   node languages/qdk/build.ts <out-dir>
 */
import { join } from "node:path";
import { build, type InlineConfig, type Rollup } from "vite";

const [out] = process.argv.slice(2);
if (!out) throw new Error("usage: build.ts <out-dir>");

const kit = join(import.meta.dirname, "node_modules/qsharp-lang");
const config = (name: string, more: InlineConfig["build"]): InlineConfig => ({
  configFile: false,
  logLevel: "warn",
  resolve: {
    alias: [
      // The drawing imports two files of a directory that the npm package has only as JavaScript.
      { find: /^.*\/src\/data-structures\//, replacement: `${kit}/dist/data-structures/` },
      { find: "qsharp-lang", replacement: kit },
    ],
  },
  build: {
    outDir: out,
    emptyOutDir: false,
    minify: false,
    cssMinify: true,
    target: "es2022",
    lib: {
      entry: join(import.meta.dirname, `${name}.ts`),
      formats: ["iife"],
      name: `qdk_${name}`,
      fileName: () => `${name}.js`,
    },
    ...more,
  },
});

const [glue] = (await build(config("kit", { write: false }))) as Rollup.RollupOutput[];
const code = glue?.output[0].code;
if (!code) throw new Error("the glue was not built");
const banner = `function makeKit(globalThis) {\n${code}\nreturn qdk_kit;\n}`;
for (const name of ["lsp", "run"])
  await build(config(name, { rollupOptions: { output: { banner } } }));
