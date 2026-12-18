/**
 * Bundles workers of the JavaScript and TypeScript packages, each entry into one classic
 * script `<name>.js` with everything it imports: a worker's files are only what the package
 * lists, so it cannot import its neighbours. Run by modules/languages/javascript.nix
 * (TypeScript 6's `typescript.js` is not bundled: its workers load it with `importScripts`)
 * and modules/languages/typescript.nix (TypeScript 7's API is bundled; `tsc.wasm` is not).
 *
 *   node languages/javascript/build.ts <out-dir> <entry.ts>…
 */
import { basename, resolve } from "node:path";
import { build } from "vite";

const [out, ...entries] = process.argv.slice(2);
if (!out || entries.length === 0) throw new Error("usage: build.ts <out-dir> <entry.ts>…");

for (const entry of entries) {
  const name = basename(entry, ".ts");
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
        entry: resolve(entry),
        formats: ["iife"],
        name: name.replace(/\W/g, "_"),
        fileName: () => `${name}.js`,
      },
    },
  });
}
