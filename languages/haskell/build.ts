/**
 * Builds the Haskell package's two scripts from the pinned upstream files:
 *
 *   ghc.mjs     the dynamic linker (`dyld.mjs`, `prelude.mjs`, `post-link.mjs`
 *               of haskell-wasm/ghc-in-browser) and the WASI shim it needs,
 *               bundled into one ES module that the worker imports from a
 *               blob: URL (it uses top-level `await`, so it cannot be a
 *               classic script)
 *   worker.js   the worker (./worker.ts), one classic script (a module worker
 *               made from a blob: URL does not start in Chromium inside the
 *               frame's opaque origin)
 *
 * The one change to upstream's code: `dyld.mjs` imports the WASI shim from a
 * CDN at run time (`https://esm.sh/gh/haskell-wasm/browser_wasi_shim`); the
 * import now names the shim's own source, pinned and bundled.
 *
 *   node languages/haskell/build.ts <upstream-dir> <shim-src-dir> <out-dir>
 *
 * `upstream-dir` holds the three files, `shim-src-dir` the shim's `src/`.
 * Run by modules/languages/haskell.nix.
 */
import { copyFileSync, cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";

const [upstream, shim, out] = process.argv.slice(2);
if (!upstream || !shim || !out) throw new Error("usage: build.ts <upstream> <shim-src> <out>");

const CDN_IMPORT = 'wasi = await import("https://esm.sh/gh/haskell-wasm/browser_wasi_shim");';

const work = mkdtempSync(join(tmpdir(), "haskell-"));
cpSync(shim, join(work, "shim"), { recursive: true });
for (const file of ["prelude.mjs", "post-link.mjs"])
  copyFileSync(join(upstream, file), join(work, file));
const dyld = readFileSync(join(upstream, "dyld.mjs"), "utf8");
if (dyld.split(CDN_IMPORT).length !== 2)
  throw new Error("dyld.mjs no longer imports the shim as expected");
writeFileSync(
  join(work, "dyld.mjs"),
  dyld.replace(CDN_IMPORT, 'wasi = await import("./shim/index.ts");'),
);
writeFileSync(
  join(work, "ghc.mjs"),
  [
    'export { DyLDBrowserHost, main } from "./dyld.mjs";',
    'export { ConsoleStdout, Directory, File, PreopenDirectory, WASI } from "./shim/index.ts";',
    "",
  ].join("\n"),
);

await build({
  configFile: false,
  resolve: { preserveSymlinks: true },
  logLevel: "warn",
  build: {
    outDir: out,
    emptyOutDir: false,
    minify: false,
    target: "esnext",
    lib: { entry: join(work, "ghc.mjs"), formats: ["es"], fileName: () => "ghc.mjs" },
    rollupOptions: { output: { codeSplitting: false } },
  },
});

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
      entry: join(import.meta.dirname, "worker.ts"),
      formats: ["iife"],
      name: "haskell_worker",
      fileName: () => "worker.js",
    },
  },
});
