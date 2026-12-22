/**
 * Bundles the workers of the Dart package, each into one classic script: `lsp.js`, `run.js`, and
 * `program.js`, which the run worker starts for each program. The first two hold the JavaScript
 * that dart2wasm wrote beside the module they load. Run by modules/languages/dart.nix.
 *
 *   node languages/dart/build.ts <Dart's version> <compiler-dir> <server-dir> <out-dir>
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";

const [version, compiler, server, out] = process.argv.slice(2);
if (!version || !compiler || !server || !out)
  throw new Error("usage: build.ts <version> <compiler-dir> <server-dir> <out-dir>");

const scratch = mkdtempSync(join(tmpdir(), "dart-workers-"));
try {
  const support = join(scratch, "support.js");
  const test = readFileSync(join(compiler, "compiler.support.js"), "utf8").trim();
  writeFileSync(support, `export default ${test};\n`);
  for (const name of ["lsp", "run", "program"]) {
    await build({
      configFile: false,
      resolve: {
        preserveSymlinks: true,
        alias: {
          "dart-compiler": join(compiler, "compiler.mjs"),
          "dart-server": join(server, "server.mjs"),
          "dart-support": support,
        },
      },
      logLevel: "warn",
      define: { __DART_VERSION__: JSON.stringify(version) },
      build: {
        outDir: out,
        emptyOutDir: false,
        minify: true,
        target: "es2022",
        lib: {
          entry: join(import.meta.dirname, `${name}.ts`),
          formats: ["iife"],
          name: `dart_${name}`,
          fileName: () => `${name}.js`,
        },
      },
    });
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
