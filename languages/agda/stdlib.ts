/**
 * Builds `stdlib.bin`, the part of Agda's standard library that the package
 * bundles, with every module precompiled (./engine.ts says where it goes in
 * the file system). Run by modules/languages/agda.nix:
 *
 *   node stdlib.ts AGDA_WASM STDLIB_DIR MODULES OUT
 *
 * STDLIB_DIR is a checkout of the library (`src/` and its `.agda-lib` file);
 * MODULES the modules a program may import, separated by commas. With none
 * (an empty MODULES), the archive is empty and a program imports only Agda's
 * built-in modules.
 *
 * Checking the library from its sources takes minutes in WebAssembly (the
 * default modules' closure, 154 modules, about two), so a run could not
 * import it. Agda writes an interface (`.agdai`, beside the source) for each module it
 * checks, and loads that instead of the source when the source's hash still
 * matches. So this script loads one module that imports MODULES, with the
 * compiler the page runs, here in Node.js, and keeps the sources and interfaces
 * of the modules that were checked: the closure of MODULES, nothing else.
 * A program that imports one of them then loads an interface.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { commands } from "./commands.ts";
import { pack } from "../pack.ts";
import { type Files, filesUnder, runAgda } from "./engine.ts";
import { Directory } from "@bjorn3/browser_wasi_shim";

const [wasmPath, stdlibDir, modules, out] = process.argv.slice(2);
if (!wasmPath || !stdlibDir || modules === undefined || !out)
  throw new Error("usage: stdlib.ts AGDA_WASM STDLIB_DIR MODULES OUT");
const MODULES = modules.split(",").filter((m) => m !== "");
if (MODULES.length === 0) {
  writeFileSync(out, pack([]));
  process.exit(0);
}

function collect(dir: string, files: Files = new Map()): Files {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) collect(path, files);
    else files.set(relative(stdlibDir as string, path), readFileSync(path));
  }
  return files;
}

const all = new Map<string, Uint8Array>([
  ["standard-library.agda-lib", readFileSync(join(stdlibDir, "standard-library.agda-lib"))],
  ...collect(join(stdlibDir, "src")),
]);

const program = `module Everything where\n${MODULES.map((m) => `open import ${m} using ()\n`).join("")}`;
const module = await WebAssembly.compile(readFileSync(wasmPath));
const started = performance.now();
const run = runAgda(module, all, program, (file) => [commands.load(file)]);
const errors = run.responses.flatMap((r) => r.messages).filter((m) => m.severity === "error");
if (run.crash || errors.length > 0) {
  console.error(run.log.join("\n"), run.crash ?? "");
  console.error(errors.map((e) => e.text).join("\n"));
  throw new Error("precompiling the standard library failed");
}

const std = run.root.get("std");
if (!(std instanceof Directory)) throw new Error("no library directory");
const written = filesUnder(std);
const kept: Files = new Map([
  ["standard-library.agda-lib", all.get("standard-library.agda-lib")],
] as [string, Uint8Array][]);
let count = 0;
for (const [path, data] of written) {
  const m = /^(src\/.*)\.agdai$/.exec(path);
  if (!m?.[1]) continue;
  const source = all.get(`${m[1]}.agda`);
  if (!source) throw new Error(`no source for the interface ${path}`);
  kept.set(path, data);
  kept.set(`${m[1]}.agda`, source);
  count++;
}
if (count === 0) throw new Error("Agda wrote no interfaces");
const archive = pack([...kept].sort(([a], [b]) => (a < b ? -1 : 1)));
console.error(
  `${count} modules, ${(archive.length / 1e6).toFixed(1)} MB, checked in ${Math.round(performance.now() - started)} ms`,
);
writeFileSync(out, archive);
