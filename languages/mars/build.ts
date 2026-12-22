/**
 * Bundles the two workers of the RISC-V and the MIPS package, each into one classic script
 * (`lsp.js`, `run.js`) with everything it imports. The simulator is not bundled: they load
 * `simulator.js` with `importScripts`. Run by modules/languages/mars.nix.
 *
 *   node languages/mars/build.ts <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const out = process.argv[2];
if (!out) throw new Error("usage: build.ts <out-dir>");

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
        name: `mars_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}
