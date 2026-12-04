/**
 * Packs the standard library's sources for the analysis: the `src` tree of
 * the crates rust-analyzer needs, from a toolchain's `rust-src` component, as
 * one JSON array of `[crate, path in the crate, text]`.
 *
 * `hashbrown` is not in `rust-src`: `std`'s hash maps are built on it, and
 * without it the type parameters of `HashMap` have no variance, so inference
 * through them fails. The caller gives its source directory.
 *
 * Left out: tests and benchmarks (`cfg(test)` is off), and the crates that
 * `core` and `std` pull in by `#[path]` from outside their own tree
 * (`stdarch`, `portable-simd`, `backtrace`), which are most of the size and of
 * the analysis time. Their modules stay declared but empty.
 *
 *   node languages/rust/sysroot.ts LIBRARY HASHBROWN OUT.json
 *
 * where LIBRARY is `rust-src`'s `library` directory.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

export const CRATES = [
  "core",
  "alloc",
  "hashbrown",
  "panic_abort",
  "unwind",
  "panic_unwind",
  "std_detect",
  "std",
] as const;

function* rustFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : 1,
  )) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "tests" && entry.name !== "benches") yield* rustFiles(path);
    } else if (entry.name.endsWith(".rs") && entry.name !== "tests.rs") yield path;
  }
}

export function pack(library: string, hashbrown: string): [string, string, string][] {
  const files: [string, string, string][] = [];
  for (const crate of CRATES) {
    const root = crate === "hashbrown" ? hashbrown : join(library, crate);
    for (const file of rustFiles(join(root, "src")))
      files.push([crate, relative(root, file), readFileSync(file, "utf8")]);
  }
  return files;
}

if (import.meta.main) {
  const [library, hashbrown, out] = process.argv.slice(2);
  if (!library || !hashbrown || !out) {
    console.error("usage: sysroot.ts LIBRARY HASHBROWN OUT.json");
    process.exit(2);
  }
  const files = pack(library, hashbrown);
  writeFileSync(out, JSON.stringify(files));
  console.error(`${files.length} files`);
}
