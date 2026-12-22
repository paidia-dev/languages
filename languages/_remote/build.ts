/**
 * Bundles a package's worker on a remote into one program for Node (`remote.js`): the
 * adapter, the framework's protocol layer and worker library, and nothing else, so that the
 * jail's closure is this file, Node and the language's server. Run by modules/languages/lean.nix
 * and rocq-server.nix.
 *
 *   node languages/_remote/build.ts <remote.ts> <out-dir>
 */
import { resolve } from "node:path";
import { build } from "vite";

const [entry, out] = process.argv.slice(2);
if (!entry || !out) throw new Error("usage: build.ts <remote.ts> <out-dir>");

await build({
  configFile: false,
  resolve: { preserveSymlinks: true },
  logLevel: "warn",
  ssr: { noExternal: true, target: "node" },
  build: {
    outDir: out,
    emptyOutDir: false,
    minify: false,
    target: "node24",
    ssr: resolve(entry),
    rollupOptions: { output: { format: "es", entryFileNames: "remote.js" } },
  },
});
