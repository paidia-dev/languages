/**
 * Bundles the worker of the package for formulas, with Temml's source, into one classic script. Speech Rule
 * Engine is not in it: the worker loads it from the package's files. Run by modules/languages/latex-math.nix,
 * which puts Temml into `node_modules` beside this file.
 *
 *   node languages/latex-math/build.ts <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const [out] = process.argv.slice(2);
if (!out) throw new Error("usage: build.ts <out-dir>");

await build({
  configFile: false,
  logLevel: "warn",
  plugins: [
    {
      name: "mhchem",
      // Written for a page where Temml is a global.
      transform: (code, id) =>
        id.endsWith("/mhchem.js") ? `import temml from "temml/temml.js";\n${code}` : undefined,
    },
  ],
  build: {
    outDir: out,
    emptyOutDir: false,
    minify: false,
    target: "es2022",
    lib: {
      entry: join(import.meta.dirname, "worker.ts"),
      formats: ["iife"],
      name: "latexMath",
      fileName: () => "worker.js",
    },
  },
});
