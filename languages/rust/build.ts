/**
 * Builds the Rust package's worker, `<out>/server.js`: wasm-bindgen's glue
 * (`--target no-modules`, which defines the global `wasm_bindgen`) followed by
 * the bundled language server, in one classic script (Chromium starts no module
 * worker from the sandbox frame's blob: URL). Run by modules/languages/rust.nix.
 *
 *   node languages/rust/build.ts <out-dir> <glue.js>
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";

const [out, glue] = process.argv.slice(2);
if (!out || !glue) throw new Error("usage: build.ts <out-dir> <glue.js>");

const scratch = mkdtempSync(join(tmpdir(), "rust-worker-"));
try {
  await build({
    configFile: false,
    resolve: { preserveSymlinks: true },
    logLevel: "warn",
    build: {
      outDir: scratch,
      emptyOutDir: false,
      minify: true,
      target: "es2022",
      lib: {
        entry: join(import.meta.dirname, "server.ts"),
        formats: ["iife"],
        name: "rustServer",
        fileName: () => "server.js",
      },
    },
  });
  writeFileSync(
    join(out, "server.js"),
    `${readFileSync(glue, "utf8")}\n${readFileSync(join(scratch, "server.js"), "utf8")}`,
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
