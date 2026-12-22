/**
 * Bundles the workers of the .NET packages, each into one classic script (`lsp.js`, `run.js`, and
 * `program.js`, which the run worker starts for each program) with everything it imports: a worker's files are only what the package lists, so it cannot import
 * its neighbours. Run by modules/languages/_dotnet/default.nix:
 *
 *   node languages/_dotnet/build.ts <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const out = process.argv[2];
if (!out) throw new Error("usage: build.ts <out-dir>");

for (const [name, entry] of [
  ["lsp", "lsp.ts"],
  ["run", "run.ts"],
  ["program", "program-worker.ts"],
] as const) {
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
        entry: join(import.meta.dirname, entry),
        formats: ["iife"],
        name: `dotnet_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}
