/**
 * Bundles the two workers of the SQL package, each into one classic script
 * (`lsp.js`, `run.js`) with everything it imports: a worker's files are only
 * what the package lists, so it cannot import its neighbours. sql.js itself
 * is not bundled: both load `sql-wasm.js` with `importScripts` and give it
 * `sql-wasm.wasm`. Both are the npm package's browser build (`dist/sql-wasm-browser.*`,
 * which needs no Node.js modules), copied beside the workers with its licence.
 * Run by modules/languages/sql.nix.
 *
 *   node languages/sql/build.ts <out-dir>
 */
import { copyFile, mkdir } from "node:fs/promises";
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
      minify: true,
      target: "es2022",
      lib: {
        entry: join(import.meta.dirname, `${name}.ts`),
        formats: ["iife"],
        name: `sql_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}

const dist = join(import.meta.dirname, "../../node_modules/sql.js");
await mkdir(out, { recursive: true });
await copyFile(join(dist, "dist/sql-wasm-browser.js"), join(out, "sql-wasm.js"));
await copyFile(join(dist, "dist/sql-wasm-browser.wasm"), join(out, "sql-wasm.wasm"));
await copyFile(join(dist, "LICENSE"), join(out, "sql.js.LICENSE"));
