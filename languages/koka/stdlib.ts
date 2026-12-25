/**
 * Builds `stdlib.json`, the file system Koka's compiler and language server
 * work in (./engine.ts has its layout): the standard library's sources, the
 * package's own modules, and every one of them precompiled. Run by
 * modules/languages/koka.nix:
 *
 *   node stdlib.ts KOKA_WASM KOKA_LIB MODULES_DIR VERSION OUT [fail|skip]
 *
 * KOKA_LIB is Koka's `lib/` (the standard library's sources and toc.kk, the
 * table of its modules); MODULES_DIR holds the package's own modules, a `.kk`
 * file per module at its path ("my/lib.kk"), or is empty.
 *
 * The modules are precompiled by the compiler the page runs, here in Node.js:
 * one compile of a program that imports every module of toc.kk and every
 * module of MODULES_DIR. Its build directory then holds each module's
 * interface (.kki) and JavaScript (.mjs), which go to lib/js-debug/, where
 * the compiler loads them instead of compiling them again, so that a run
 * in a browser compiles only the program. The sources stay
 * too: the compiler finds a module by its source first.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { type Compiled, Compiler, fileName } from "./engine.ts";
import { namedModules } from "./reject.ts";

const [wasmPath, kokaLib, modulesDir, version, out, onReject = "fail"] = process.argv.slice(2);
if (!wasmPath || !kokaLib || !modulesDir || !version || !out)
  throw new Error("usage: stdlib.ts KOKA_WASM KOKA_LIB MODULES_DIR VERSION OUT [fail|skip]");
if (onReject !== "fail" && onReject !== "skip")
  throw new Error(`onReject is "fail" or "skip", not "${onReject}"`);

/** The files under `dir` whose name passes `keep`, by path relative to `root`. */
function collect(
  root: string,
  dir: string,
  keep: (name: string) => boolean,
  files: Map<string, string>,
) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) collect(root, path, keep, files);
    else if (keep(entry.name)) files.set(relative(root, path), readFileSync(path, "utf8"));
  }
  return files;
}

// Sources: the standard library's Koka and the JavaScript its externals
// include; the package's modules at the root.
const sources = collect(kokaLib, join(kokaLib, "std"), (n) => /\.(kk|js)$/.test(n), new Map());
const files = new Map([...sources].map(([path, text]) => [`share/lib/${path}`, text]));
const own = collect(modulesDir, modulesDir, (n) => n.endsWith(".kk"), new Map());
for (const [path, text] of own) files.set(path, text);

// std/core and std/core/types are imported by every module implicitly;
// importing them by name as well makes `()` ambiguous in the generated main.
const stdModules = [
  ...readFileSync(join(kokaLib, "toc.kk"), "utf8").matchAll(/^pub import (\S+)/gm),
]
  .map((m) => m[1] as string)
  .filter((m) => m !== "std/core" && m !== "std/core/types");
let ownModules = [...own.keys()].map((p) => p.replace(/\.kk$/, ""));

const module = await WebAssembly.compile(readFileSync(wasmPath));
const started = performance.now();
// One compile of every module. A module of the package that the compiler
// rejects fails the build (`fail`), naming it; or is left out (`skip`), named
// in the log, and the rest compiled again until none is rejected: a module
// that imported a rejected one is rejected in its turn.
const skipped: string[] = [];
let result: Compiled;
for (;;) {
  const program = `${[...stdModules, ...ownModules].map((m) => `import ${m}\n`).join("")}\npub fun main()\n  ()\n`;
  const compiler = new Compiler(
    module,
    new Map([...files].map(([path, text]) => [path, new TextEncoder().encode(text)])),
  );
  result = compiler.compile("main", program);
  if (result.success) break;
  const log = `${result.log.slice(-40).join("\n")}\n${result.errors.join("\n")}`;
  const rejected = namedModules(log, ownModules);
  if (onReject === "skip" && rejected.length > 0) {
    console.error(
      `skipping ${rejected.join(", ")}: the compiler rejects ${rejected.length > 1 ? "them" : "it"}`,
    );
    for (const m of rejected) files.delete(`${m}.kk`);
    ownModules = ownModules.filter((m) => !rejected.includes(m));
    skipped.push(...rejected);
    continue;
  }
  console.error(log);
  throw new Error(
    rejected.length > 0
      ? `the compiler rejects ${rejected.join(", ")} (onReject = "skip" leaves them out)`
      : "precompiling the standard library failed",
  );
}
if (skipped.length > 0) console.error(`left out, rejected by the compiler: ${skipped.join(", ")}`);
let count = 0;
for (const [name, text] of result.output) {
  if (!/\.(kki|mjs)$/.test(name) || /^main(_at_main)?\./.test(name)) continue;
  files.set(`lib/js-debug/${name}`, new TextDecoder().decode(text));
  count++;
}
for (const m of ownModules) {
  const name = `${fileName(m)}.kki`;
  if (!files.has(`lib/js-debug/${name}`)) throw new Error(`no precompiled interface ${name}`);
}
console.error(
  `precompiled ${count} files (${stdModules.length} + ${ownModules.length} modules imported) in ${Math.round(performance.now() - started)} ms`,
);

writeFileSync(out, JSON.stringify({ version, files: Object.fromEntries([...files].sort()) }));
