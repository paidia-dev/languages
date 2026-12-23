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
 *   classlib.bin       the class library, which a program is linked with
 *   lsp.js, run.js     the workers (./lsp.ts, ./run.ts) with TeaVM's runtime, each one
 *                      classic script
 */
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { build, type Plugin } from "vite";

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

/**
 * TeaVM's runtime, changed in one place: it compiles a program's bytes in the worker's own thread. Why:
 * ../program-module.ts.
 */
const RUNTIME = "compiler.wasm-runtime.js";
const BEHIND = 'return await WebAssembly.compile(e,{builtins:["js-string"]})';
const HERE = 'return new WebAssembly.Module(e,{builtins:["js-string"]})';
const parts = readFileSync(join(dist, RUNTIME), "utf8").split(BEHIND);
if (parts.length !== 2) throw new Error(`${RUNTIME}: expected one ${BEHIND}`);
const runtime = parts.join(HERE);
const teavmRuntime: Plugin = {
  name: "teavm-runtime",
  resolveId: (id) => (id === "teavm-runtime" ? "\0teavm-runtime" : undefined),
  load: (id) => (id === "\0teavm-runtime" ? runtime : undefined),
};

for (const name of ["lsp", "run"]) {
  await build({
    configFile: false,
    plugins: [teavmRuntime],
    resolve: { preserveSymlinks: true },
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
