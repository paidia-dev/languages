/**
 * Splits GHC's root file system (modules/languages/_haskell/rootfs.nix lays it out) into what the Haskell package ships:
 *
 *   so/<name>.so   every WebAssembly library, a file of its own, so that the
 *                  worker can compile it from the download without copying it
 *                  into memory first
 *   <name>.pack    every other file, one after another
 *   <name>.json    `{ libs: { "/tmp/clib/libc.so": "so/libc.so", … },
 *                    files: [{ path, offset, length }, …] }`: where each
 *                  one goes in the worker's file system (paths absolute)
 *
 *   node languages/haskell/rootfs.ts <unpacked-root> <out-dir> [name]
 *
 * It runs twice (modules/languages/_haskell/rootfs.nix): `rootfs` for the
 * compiler's files, the same for every package that has the compiler, so that
 * a site that serves several keeps one copy (the framework's docs/decisions/D70.md, "Haskell"); and
 * `packages` for the Hackage packages' files and their package database
 * cache, which the worker lays over the first. A package without packages
 * has an empty `packages` pack.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const [root, out, name = "rootfs"] = process.argv.slice(2);
if (!root || !out) throw new Error("usage: rootfs.ts <unpacked-root> <out-dir> [name]");

function* walk(prefix = ""): Generator<string> {
  for (const name of readdirSync(join(root as string, prefix)).sort()) {
    const path = `${prefix}/${name}`;
    if (statSync(join(root as string, path)).isDirectory()) yield* walk(path);
    else yield path;
  }
}

mkdirSync(join(out, "so"), { recursive: true });
const libs: Record<string, string> = {};
const files: { path: string; offset: number; length: number }[] = [];
const chunks: Buffer[] = [];
let offset = 0;
for (const path of walk()) {
  const bytes = readFileSync(join(root, path));
  if (path.endsWith(".so")) {
    const file = `so/${basename(path)}`;
    if (existsSync(join(out, file))) throw new Error(`two libraries named ${file}`);
    libs[path] = file;
    writeFileSync(join(out, file), bytes);
  } else {
    files.push({ path, offset, length: bytes.length });
    chunks.push(bytes);
    offset += bytes.length;
  }
}
writeFileSync(join(out, `${name}.pack`), Buffer.concat(chunks));
writeFileSync(join(out, `${name}.json`), `${JSON.stringify({ libs, files })}\n`);
console.log(`${Object.keys(libs).length} libraries, ${files.length} files, ${offset} bytes packed`);
