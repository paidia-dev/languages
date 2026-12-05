/**
 * Bundles the workers' glue into classic scripts: the toplevel worker's
 * (./toplevel.ts, with `serve` from @code-playgrounds/worker) as `<out>/toplevel.js`,
 * and the language server's loader (./lsp.ts) as `<out>/lsp.js`. OxCaml's
 * package bundles its own toplevel entry (../oxcaml/toplevel.ts) the same way.
 *
 *   node languages/ocaml/build.ts <out> [entry]
 */
import { join } from "node:path";
import { build } from "vite";

const [out, toplevel = join(import.meta.dirname, "toplevel.ts")] = process.argv.slice(2);
if (!out) {
  console.error("usage: build.ts <out> [entry]");
  process.exit(2);
}

const bundle = (entry: string, name: string, fileName: string, empty: boolean) =>
  build({
    configFile: false,
    resolve: { preserveSymlinks: true },
    logLevel: "warn",
    build: {
      outDir: out,
      emptyOutDir: empty,
      minify: true,
      target: "es2022",
      lib: { entry, formats: ["iife"], name, fileName: () => fileName },
    },
  });

await bundle(toplevel, "playgroundOcamlToplevel", "toplevel.js", true);
await bundle(join(import.meta.dirname, "lsp.ts"), "playgroundOcamlLsp", "lsp.js", false);
