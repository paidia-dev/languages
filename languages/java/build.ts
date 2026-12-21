/**
 * Builds the Java package's files from teavm-javac's distribution (`:compiler:createDist`),
 * run by modules/languages/java.nix:
 *
 *   node languages/java/build.ts <out-dir> <dist-dir> <deobfuscator.wasm>
 *
 * Writes:
 *
 *   compiler.wasm      javac and TeaVM's compiler
 *   deobfuscator.wasm  TeaVM's reader of a program's debug information: an exception's places
 *   sdk.bin            the class library's signatures, for javac
 *   classlib.bin       TeaVM's class library, which a program is linked with
 *   lsp.js, run.js     the workers (./lsp.ts, ./run.ts) with TeaVM's runtime, each one
 *                      classic script
 */
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { build } from "vite";

const [out, dist, deobfuscator] = process.argv.slice(2);
if (!out || !dist || !deobfuscator)
  throw new Error("usage: build.ts <out-dir> <dist-dir> <deobfuscator.wasm>");
mkdirSync(out, { recursive: true });

const FILES = {
  "compiler.wasm": "compiler.wasm",
  "compile-classlib-teavm.bin": "sdk.bin",
  "runtime-classlib-teavm.bin": "classlib.bin",
};
for (const [from, to] of Object.entries(FILES)) copyFileSync(join(dist, from), join(out, to));
copyFileSync(deobfuscator, join(out, "deobfuscator.wasm"));

for (const name of ["lsp", "run"]) {
  await build({
    configFile: false,
    resolve: {
      preserveSymlinks: true,
      alias: { "teavm-runtime": join(dist, "compiler.wasm-runtime.js") },
    },
    logLevel: "warn",
    build: {
      outDir: out,
      emptyOutDir: false,
      minify: true,
      target: "es2022",
      lib: {
        entry: join(import.meta.dirname, `${name}.ts`),
        formats: ["iife"],
        name: `java_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}
