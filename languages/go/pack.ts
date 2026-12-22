/**
 * Packs the standard library the toolchain built (modules/languages/go.nix) as the workers read it
 * (./library.ts):
 *
 *   node languages/go/pack.ts <out-dir> <list.json> <archives-dir> <sources-dir> <version>
 *
 * `list.json` is what `go list -json=ImportPath,Name,GoFiles,Imports` says of every package of the
 * library, a list; `archives-dir` holds each as `<path>.a`, `sources-dir` is the release's `src`,
 * beside its `lib`.
 * Writes:
 *
 *   library.json          the packages, with the pack each is in
 *   library/<name>.pack   the archives, for the run, and in the first the time zones
 *   sources.pack          the sources, for the language server, and `packages.json`, what `go list`
 *                         says of them
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ListedPackage } from "./go-command.ts";
import { pack } from "../pack.ts";
import { closure, isPublic, type LibraryIndex, LISTED, PACKS, packFile, ZONES } from "./library.ts";

const [out, listFile, archives, sources, version] = process.argv.slice(2);
if (!out || !listFile || !archives || !sources || !version)
  throw new Error("usage: pack.ts <out-dir> <list.json> <archives-dir> <sources-dir> <version>");

const listed = new Map(
  (JSON.parse(readFileSync(listFile, "utf8")) as ListedPackage[]).map((p) => [p.ImportPath, p]),
);

// Every package a program may import, and what those need: the rest is the toolchain's own tests.
const all: LibraryIndex = {
  version,
  packages: Object.fromEntries(
    [...listed].map(([path, p]) => [path, { pack: "", imports: p.Imports ?? [] }]),
  ),
};
const kept = closure(
  all,
  [...listed.keys()].filter((path) => isPublic(path) && path !== "testing/cryptotest"),
);

/** Not compiled, so without an archive: the language server alone reads them. */
const DOCUMENTATION = new Set(["builtin", "unsafe"]);

mkdirSync(join(out, "library"), { recursive: true });
const index: LibraryIndex = { version, packages: {} };
for (const { name, packages } of PACKS) {
  const roots = [...kept].filter((path) => isPublic(path) && packages.test(path));
  const members = [...closure(all, roots)]
    .filter((path) => index.packages[path] === undefined)
    .sort();
  for (const path of members)
    index.packages[path] = { pack: packFile(name), imports: listed.get(path)?.Imports ?? [] };
  const files = members
    .filter((path) => !DOCUMENTATION.has(path))
    .map((path) => [path, readFileSync(join(archives, `${path}.a`))] as const);
  if (name === PACKS[0]?.name)
    files.push([ZONES, readFileSync(join(sources, "../lib/time/zoneinfo.zip"))]);
  writeFileSync(join(out, packFile(name)), pack(files));
  console.log(`${name}: ${files.length} files`);
}
// They hold no code, and nothing to load.
for (const path of DOCUMENTATION) delete index.packages[path];
for (const p of Object.values(index.packages))
  p.imports = p.imports.filter((path) => !DOCUMENTATION.has(path));
writeFileSync(join(out, "library.json"), `${JSON.stringify(index)}\n`);

const packages = [...kept].sort().flatMap((path) => listed.get(path) ?? []);
writeFileSync(
  join(out, "sources.pack"),
  pack([
    [LISTED, new TextEncoder().encode(JSON.stringify(packages))],
    ...packages.flatMap((p) =>
      (p.GoFiles ?? []).map((file) => {
        const path = `${p.ImportPath}/${file}`;
        return [path, readFileSync(join(sources, path))] as const;
      }),
    ),
  ]),
);
