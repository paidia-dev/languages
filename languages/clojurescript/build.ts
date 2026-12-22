/**
 * Bundles the workers of the ClojureScript package, each into one classic script: `lsp.js`,
 * `run.js`, and `program.js`, which the run worker starts for each program. The compiler and its
 * libraries are not bundled: the workers load them from the package's files. Run by
 * modules/languages/clojurescript.nix.
 *
 *   node languages/clojurescript/build.ts <ClojureScript's version> <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const [version, out] = process.argv.slice(2);
if (!version || !out) throw new Error("usage: build.ts <version> <out-dir>");

for (const name of ["lsp", "run", "program"]) {
  await build({
    configFile: false,
    resolve: { preserveSymlinks: true },
    logLevel: "warn",
    define: { __CLOJURESCRIPT_VERSION__: JSON.stringify(version) },
    build: {
      outDir: out,
      emptyOutDir: false,
      minify: false,
      target: "es2022",
      lib: {
        entry: join(import.meta.dirname, `${name}.ts`),
        formats: ["iife"],
        name: `clojurescript_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}
