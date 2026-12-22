/**
 * Packs files (./pack.ts), each by its name:
 *
 *   node languages/_dotnet/pack-files.ts <out> [<file>...]
 *
 * writes `<out>.1.wasm`, `<out>.2.wasm` and so on, none over 16 MiB unless one file is: a larger file
 * of the package would be cut into parts, which web servers do not compress.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { pack } from "./pack.ts";

/** With room for the names. */
const MOST = 16 * 2 ** 20 - 2 ** 16;

type Named = [name: string, bytes: Uint8Array];

/**
 * The files by name in the fewest groups of about the same size that stay under `most` bytes. A
 * larger file has a group to itself.
 */
export function shared(files: Named[], most: number): Named[][] {
  const total = files.reduce((sum, [, bytes]) => sum + bytes.length, 0);
  for (let count = Math.max(1, Math.min(files.length, Math.ceil(total / most))); ; count++) {
    const groups = into(count, files);
    if (groups.every(({ size, files }) => size <= most || files.length === 1))
      return groups.map((group) => group.files);
  }
}

function into(count: number, files: Named[]) {
  const groups = Array.from({ length: count }, () => ({ size: 0, files: [] as Named[] }));
  const byName = ([one]: Named, [other]: Named) => (one < other ? -1 : one > other ? 1 : 0);
  const largestFirst = files
    .toSorted(byName)
    .toSorted(([, one], [, other]) => other.length - one.length);
  for (const file of largestFirst) {
    const least = groups.reduce((least, group) => (group.size < least.size ? group : least));
    least.files.push(file);
    least.size += file[1].length;
  }
  for (const group of groups) group.files.sort(byName);
  return groups;
}

if (import.meta.main) {
  const [out, ...files] = process.argv.slice(2);
  if (!out) throw new Error("usage: pack-files.ts <out> [<file>...]");
  const named = files.map((file): Named => [basename(file), readFileSync(file)]);
  shared(named, MOST).forEach((group, at) => {
    writeFileSync(`${out}.${at + 1}.wasm`, pack(group));
  });
}
