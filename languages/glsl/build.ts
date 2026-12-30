/**
 * Bundles the two workers of the GLSL package, each into one classic script (`lsp.js`, `run.js`). Khronos' tools are
 * not bundled: both load them from the package's files. Run by modules/languages/glsl.nix:
 *
 *   node languages/glsl/build.ts <glslang's version> <out-dir>
 */
import { join } from "node:path";
import { build } from "vite";

const [version, out] = process.argv.slice(2);
if (!version || !out) throw new Error("usage: build.ts <version> <out-dir>");

for (const name of ["lsp", "run"]) {
  await build({
    configFile: false,
    resolve: { preserveSymlinks: true },
    logLevel: "warn",
    define: { __GLSLANG_VERSION__: JSON.stringify(version) },
    build: {
      outDir: out,
      emptyOutDir: false,
      minify: false,
      target: "es2022",
      lib: {
        entry: join(import.meta.dirname, `${name}.ts`),
        formats: ["iife"],
        name: `glsl_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}
