/**
 * Bundles the worker of the Graphviz package into one classic script. Graphviz, as WebAssembly, is a
 * string in @viz-js/viz, so there is no other file. Run by modules/languages/dot.nix.
 *
 *   node languages/dot/build.ts <version> <directory of the npm packages> <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const [version, packages, out] = process.argv.slice(2);
if (!version || !packages || !out)
  throw new Error("usage: build.ts <version> <packages> <out-dir>");

await build({
  configFile: false,
  logLevel: "warn",
  resolve: {
    preserveSymlinks: true,
    alias: {
      "@viz-js/viz": join(packages, "@viz-js/viz/dist/viz.js"),
      "dot-language-support": join(packages, "dot-language-support/dist/index.mjs"),
      "vscode-languageserver-textdocument": join(
        packages,
        "vscode-languageserver-textdocument/lib/esm/main.js",
      ),
      "vscode-languageserver-types": join(packages, "vscode-languageserver-types/lib/esm/main.js"),
    },
  },
  define: {
    __GRAPHVIZ_VERSION__: JSON.stringify(version),
    // Where Emscripten's code would look for a file; there is none.
    "import.meta.url": '""',
  },
  build: {
    outDir: out,
    minify: false,
    target: "es2022",
    lib: {
      entry: join(import.meta.dirname, "server.ts"),
      formats: ["iife"],
      name: "graphviz",
      fileName: () => "server.js",
    },
  },
});
