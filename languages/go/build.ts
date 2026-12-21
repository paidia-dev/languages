/**
 * Bundles the Go package's two workers, `<out>/run.js` and `<out>/lsp.js`: Go's own
 * `wasm_exec.js` (the glue of its js port, which defines `Go`) followed by the bundled worker, each
 * in one classic script (Chromium starts no module worker from the sandbox frame's blob: URL). Run
 * by modules/languages/go.nix.
 *
 *   node languages/go/build.ts <out-dir> <wasm_exec.js>
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";

const [out, glue] = process.argv.slice(2);
if (!out || !glue) throw new Error("usage: build.ts <out-dir> <wasm_exec.js>");

// The glue takes the system from these names when it is loaded, or puts stubs there that refuse
// everything; ./process.ts sets them for each program, also where the world makes one read-only.
const SYSTEM =
  'for (const name of ["fs", "process", "path"]) Object.defineProperty(globalThis, name, { value: {}, writable: true, configurable: true });';

const scratch = mkdtempSync(join(tmpdir(), "go-workers-"));
try {
  for (const name of ["run", "lsp"]) {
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
          name: `go_${name}`,
          fileName: () => `${name}.js`,
        },
      },
    });
    writeFileSync(
      join(out, `${name}.js`),
      [SYSTEM, readFileSync(glue, "utf8"), readFileSync(join(scratch, `${name}.js`), "utf8")].join(
        "\n",
      ),
    );
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
