/**
 * Bundles the Lean package's worker on a remote into one program for Node (`remote.js`): the
 * adapter, the framework's protocol layer and worker library, and nothing else, so that the
 * jail's closure is this file, Node and Lean. Run by modules/languages/lean.nix.
 *
 *   node languages/lean/build.ts <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const out = process.argv[2];
if (!out) throw new Error("usage: build.ts <out-dir>");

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
    ssr: join(import.meta.dirname, "remote.ts"),
    rollupOptions: { output: { format: "es", entryFileNames: "remote.js" } },
  },
});
