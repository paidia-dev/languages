/**
 * Bundles the two workers of the SQL package, each into one classic script
 * (`lsp.js`, `run.js`) with everything it imports: a worker's files are only
 * what the package lists, so it cannot import its neighbours. SQLite itself
 * is not bundled: both load `sqlite3.js` with `importScripts`, SQLite's own
 * build (modules/languages/sql.nix), which the package carries beside them
 * once. This minifies it: it stays a classic script that defines the global
 * `sqlite3InitModule`, with its licence comments. Run by
 * modules/languages/sql.nix.
 *
 *   node languages/sql/build.ts <out-dir> <sqlite3.js>
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build, minify } from "vite";

const [out, sqlite] = process.argv.slice(2);
if (!out || !sqlite) throw new Error("usage: build.ts <out-dir> <sqlite3.js>");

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

const minified = await minify("sqlite3.js", await readFile(sqlite, "utf8"), {
  module: false,
  compress: true,
  mangle: true,
  codegen: { legalComments: "inline" },
});
if (minified.errors.length > 0) throw new Error(minified.errors.map((e) => e.message).join("\n"));
await writeFile(join(out, "sqlite3.js"), minified.code);
