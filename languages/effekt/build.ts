/**
 * Builds the Effekt package's scripts. Run by modules/languages/effekt.nix:
 *
 *   node languages/effekt/build.ts <out-dir> <compiler.js> <version>
 *
 * Writes three classic scripts to the directory:
 *
 *   effekt-compiler.js  Effekt's compiler as the Scala.js build (a CommonJS
 *                       file that sets `exports.effekt`) and what the workers
 *                       need of it, as globals (./engine.ts): `effektCompiler`,
 *                       `effektVersion`, `effektStdlib`
 *   compiler.js         the compiler worker (./compiler.ts), bundled
 *   lsp.js              the language server (./lsp.ts), bundled
 *
 * Both workers load `effekt-compiler.js` with `importScripts`, so the
 * browser fetches the compiler once. A worker's files are only what the
 * package lists, so each worker is bundled with everything it imports.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "vite";

const [out, compilerPath, version] = process.argv.slice(2);
if (!out || !compilerPath || !version)
  throw new Error("usage: build.ts <out-dir> <compiler.js> <version>");

const compiler = readFileSync(compilerPath, "utf8").replace(/^\/\/# sourceMappingURL=.*$/m, "");
if (!compiler.includes("exports.effekt =")) {
  throw new Error(
    `${compilerPath} does not set exports.effekt: not Effekt's compiler for JavaScript?`,
  );
}

// The standard library's modules, from the paths of the compiler's in-memory file system.
const stdlib = [
  ...new Set(
    Array.from(
      compiler.matchAll(/"(?:common|js)\/([A-Za-z0-9_/]+)\.effekt"/g),
      ([, module]) => module,
    ),
  ),
].sort();
if (!stdlib.includes("effekt") || !stdlib.includes("list"))
  throw new Error(`${compilerPath}: the standard library's modules are not where expected`);

// The compiler runs in a function of its own, standing in for CommonJS's wrapper.
writeFileSync(
  join(out, "effekt-compiler.js"),
  `// Effekt ${version}'s compiler built for JavaScript with Scala.js, as effekt-lang.org's
// online editor runs it: Effekt (MIT), Kiama (MPL-2.0), the Scala and Scala.js
// libraries (Apache-2.0). https://github.com/effekt-lang/effekt
globalThis.effektCompiler = (() => {
const compilerExports = {};
(function (exports) {
${compiler}
}).call(globalThis, compilerExports);
return compilerExports.effekt;
})();
globalThis.effektVersion = ${JSON.stringify(version)};
globalThis.effektStdlib = ${JSON.stringify(stdlib)};
`,
);

for (const [name, entry] of [
  ["compiler", "compiler.ts"],
  ["lsp", "lsp.ts"],
] as const) {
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
        entry: join(import.meta.dirname, entry),
        formats: ["iife"],
        name: `effekt_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}
