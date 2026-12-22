/**
 * Bundles the workers of the Erlang and Elixir packages, each into one classic script with
 * everything it imports. The virtual machines and their archives are files of the package. Run
 * by modules/languages/erlang.nix and elixir.nix:
 *
 *   node languages/erlang/build.ts <out-dir> languages/erlang/{lsp,run}-{beam,atomvm}.ts
 *   node languages/erlang/build.ts <out-dir> languages/elixir/{lsp,run}.ts
 */
import { basename, resolve } from "node:path";
import { build } from "vite";

const [out, ...entries] = process.argv.slice(2);
if (!out || entries.length === 0) throw new Error("usage: build.ts <out-dir> <entry>…");

for (const entry of entries) {
  const name = basename(entry, ".ts");
  await build({
    configFile: false,
    resolve: { preserveSymlinks: true },
    logLevel: "warn",
    build: {
      outDir: resolve(out),
      emptyOutDir: false,
      minify: false,
      target: "es2022",
      lib: {
        entry: resolve(entry),
        formats: ["iife"],
        name: name.replace("-", "_"),
        fileName: () => `${name}.js`,
      },
    },
  });
}
