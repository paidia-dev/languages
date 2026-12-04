/**
 * Builds the Gleam package's two workers, `<out>/lsp.js` and `<out>/run.js`:
 * wasm-bindgen's glue (`--target no-modules`, which defines the global
 * `wasm_bindgen`) followed by the bundled worker, each in one classic script
 * (Chromium starts no module worker from the sandbox frame's blob: URL). Run by
 * modules/languages/gleam.nix.
 *
 *   node languages/gleam/build.ts <out-dir> <glue.js>
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";

const [out, glue] = process.argv.slice(2);
if (!out || !glue) throw new Error("usage: build.ts <out-dir> <glue.js>");

const scratch = mkdtempSync(join(tmpdir(), "gleam-workers-"));
try {
  for (const name of ["lsp", "run"]) {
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
          entry: join(import.meta.dirname, `${name}.ts`),
          formats: ["iife"],
          name: `gleam_${name}`,
          fileName: () => `${name}.js`,
        },
      },
    });
    writeFileSync(
      join(out, `${name}.js`),
      `${readFileSync(glue, "utf8")}\n${readFileSync(join(scratch, `${name}.js`), "utf8")}`,
    );
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
