/**
 * Packs Chibi-Scheme's Scheme libraries into one JSON object, path to text,
 * which the workers write into the WebAssembly module's in-memory file system
 * (one file to fetch instead of hundreds). Paths are relative to `lib`, which
 * the module finds at its default module path. Run by
 * modules/languages/_scheme/chibi.nix.
 *
 *   node languages/scheme/pack-library.ts <chibi lib dir> <out.json>
 *
 * Left out: tests, and what needs a network, a terminal or a package manager
 * (`chibi/net`, `chibi/term`, `chibi/snow`), none of which a browser has.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const [libArgument, out] = process.argv.slice(2);
if (!libArgument || !out) throw new Error("usage: pack-library.ts <chibi lib dir> <out.json>");
const lib: string = libArgument;

const left = ["chibi/net", "chibi/term", "chibi/snow"];
const skipped = (path: string) =>
  path.endsWith("-test.sld") || left.some((l) => path === l || path.startsWith(`${l}/`));

const files: Record<string, string> = {};

function walk(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : 1,
  )) {
    const path = join(dir, entry.name);
    const name = relative(lib, path);
    if (skipped(name)) continue;
    if (entry.isDirectory()) walk(path);
    else if (name.endsWith(".sld") || name.endsWith(".scm"))
      files[name] = readFileSync(path, "utf8");
  }
}
walk(lib);

writeFileSync(out, JSON.stringify(files));
console.log(`${Object.keys(files).length} files`);
