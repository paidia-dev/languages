/**
 * Bundles the two workers of the SPARQL package, each into one classic script. Run by
 * modules/languages/sparql.nix, which puts qlue-ls and Oxigraph into `node_modules` beside this file.
 *
 *   node languages/sparql/build.ts <Oxigraph's version> <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const [version, out] = process.argv.slice(2);
if (!version || !out) throw new Error("usage: build.ts <version> <out-dir>");

for (const name of ["lsp", "run"])
  await build({
    configFile: false,
    logLevel: "warn",
    define: { __OXIGRAPH_VERSION__: JSON.stringify(version) },
    plugins: [
      {
        // Each library names its module by `new URL("…_bg.wasm", import.meta.url)` for when it is given
        // none, which Vite would inline as data. The workers always give one.
        name: "without-default-module",
        transform: (code, id) =>
          /node_modules/.test(id)
            ? code.replace(/new URL\((['"])\w+_bg\.wasm\1, import\.meta\.url\)/, "undefined")
            : undefined,
      },
    ],
    build: {
      outDir: out,
      emptyOutDir: false,
      minify: false,
      target: "es2022",
      lib: {
        entry: join(import.meta.dirname, `${name}.ts`),
        formats: ["iife"],
        name: `sparql_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
