/**
 * Bundles the Catala package's two workers (./lsp.ts and ./run.ts, with `serve` from
 * @paidia/worker) into classic scripts, `<out-dir>/{lsp,run}.js`: a worker's files are only what
 * the package lists. Catala is not bundled: a worker loads its script from the package. Run by
 * modules/languages/catala.nix.
 *
 *   node languages/catala/build.ts <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const out = process.argv[2];
if (!out) throw new Error("usage: build.ts <out-dir>");

for (const name of ["lsp", "run"])
  await build({
    configFile: false,
    resolve: { preserveSymlinks: true },
    logLevel: "warn",
    build: {
      outDir: out,
      emptyOutDir: false,
      minify: true,
      target: "es2022",
      lib: {
        entry: join(import.meta.dirname, `${name}.ts`),
        formats: ["iife"],
        name: "playgroundCatalaWorker",
        fileName: () => `${name}.js`,
      },
    },
  });
