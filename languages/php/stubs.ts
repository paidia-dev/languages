/**
 * Writes the package's `library.json`: PHP's own functions, classes and
 * constants with their declarations, read from the stubs in PHP's source by
 * stubs.php, which runs on the interpreter the package ships. Run by
 * modules/languages/php.nix under Node:
 *
 *   node languages/php/stubs.ts <dir with php.js and php.wasm> <php source> <out-file>
 */
import { globSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { runInThisContext } from "node:vm";
import { instances } from "./engine.ts";
import type { LibraryData } from "./library.ts";

const [dir, source, out] = process.argv.slice(2);
if (!dir || !source || !out) throw new Error("usage: stubs.ts <php-dir> <php-source> <out-file>");

// The loader is built for a worker: give it the names it looks for.
Object.assign(globalThis, {
  self: globalThis,
  importScripts() {},
  location: { href: "blob:null/php" },
  WorkerGlobalScope: class {},
  require: createRequire(import.meta.url),
});
runInThisContext(`${readFileSync(join(dir, "php.js"), "utf8")}\nglobalThis.createPhp = createPhp;`);
const { createPhp } = globalThis as unknown as { createPhp: Parameters<typeof instances>[0] };
const start = instances(createPhp, await WebAssembly.compile(readFileSync(join(dir, "php.wasm"))));

const files: Record<string, string> = {};
for (const path of globSync("{Zend,main,ext/**}/*.stub.php", { cwd: resolve(source) }).sort())
  files[`${path.replaceAll("/", "-")}`] = readFileSync(join(source, path), "utf8");

let printed = "";
const php = await start();
const { status } = php.run(readFileSync(join(import.meta.dirname, "stubs.php"), "utf8"), {
  files,
  argv: ["."],
  write(stream, text) {
    if (stream === "stderr") process.stderr.write(text);
    else printed += text;
  },
});
if (status !== 0) throw new Error(`stubs.php ended with status ${status}`);
const library = JSON.parse(printed) as LibraryData;
const counts = [library.functions.length, library.classes.length, library.constants.length];
if (counts.some((n) => n < 100)) throw new Error(`stubs.php found too little: ${counts}`);
writeFileSync(out, printed);
console.log(`library.json: ${counts[0]} functions, ${counts[1]} classes, ${counts[2]} constants`);
