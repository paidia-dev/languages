/**
 * Packs Chibi-Scheme's Scheme libraries, and the package's own, into one JSON
 * object, path to text, which the workers write into the WebAssembly module's
 * in-memory file system (one file to fetch instead of hundreds). Paths are
 * relative to the given directories, and the module finds them at its default
 * module path. Run by modules/languages/_scheme/chibi.nix.
 *
 *   node languages/scheme/pack-library.ts <out.json> <chibi lib dir> <dir>...
 *
 * Left out: tests, and what needs a network, a terminal or a package manager
 * (`chibi/net`, `chibi/term`, `chibi/snow`), none of which a browser has. One file of
 * `chibi/term` stays, the colours, which `(chibi test)` imports.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const [out, ...roots] = process.argv.slice(2);
if (!out || roots.length === 0) throw new Error("usage: pack-library.ts <out.json> <dir>...");

const left = ["chibi/net", "chibi/term", "chibi/snow"];
const kept = /^chibi\/term(\/ansi\.(sld|scm))?$/;
const skipped = (path: string) =>
  path.endsWith("-test.sld") ||
  (!kept.test(path) && left.some((l) => path === l || path.startsWith(`${l}/`)));

const files: Record<string, string> = {};

function walk(root: string, dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : 1,
  )) {
    const path = join(dir, entry.name);
    const name = relative(root, path);
    if (skipped(name)) continue;
    if (entry.isDirectory()) walk(root, path);
    else if (name.endsWith(".sld") || name.endsWith(".scm"))
      files[name] = readFileSync(path, "utf8");
  }
}
for (const root of roots) walk(root, root);

writeFileSync(out, JSON.stringify(files));
console.log(`${Object.keys(files).length} files`);
