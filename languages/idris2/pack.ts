/**
 * Packs the libraries for the browser (./compiler.ts): the compiled modules (`.ttc`), the
 * package files and the support files of the backends, one after another in `libraries.bin`, and
 * their paths and sizes in `libraries.json`.
 *
 *   node languages/idris2/pack.ts <out-dir> <packages> <dir>...
 *
 * Each `<dir>` holds an `idris2-<version>` directory, as `idris2 --install` fills it;
 * `<packages>` are the ones a document may import from beside `prelude` and `base`, separated
 * by commas. They are packed with what their `.ipkg` files say they depend on, and nothing else.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const [out, names, ...dirs] = process.argv.slice(2);
if (out === undefined || names === undefined || dirs.length === 0)
  throw new Error("usage: pack.ts <out-dir> <packages> <dir>...");
const packages = names.split(",").filter((name) => name !== "");

/** Where each package is, `<name>-<version>` in one of the directories; and the `support` files. */
const places = new Map<string, { dir: string; folder: string }>();
for (const dir of dirs)
  for (const version of readdirSync(dir))
    for (const entry of readdirSync(join(dir, version)))
      places.set(entry.replace(/-[\d.]+$/, ""), { dir, folder: join(dir, version, entry) });

/** What a package file names after `depends =`: `contrib >= 0.7.0, linear`. */
function needsOf(file: string): string[] {
  if (!existsSync(file)) return [];
  const list = /^depends\s*=(.*)$/m.exec(readFileSync(file, "utf8"))?.[1] ?? "";
  return list.split(",").flatMap((need) => /[\w-]+/.exec(need)?.[0] ?? []);
}

const files = new Map<string, Buffer>();
const packed = new Set<string>();
/** The package each module is from. */
const owners = new Map<string, string>();

function add(name: string, by?: string): void {
  if (packed.has(name)) return;
  packed.add(name);
  const place = places.get(name);
  if (place === undefined)
    throw new Error(
      by === undefined
        ? `There is no library ${name}.`
        : `The library ${by} needs ${name}, which is not there: add it to \`libraries\`.`,
    );
  for (const entry of readdirSync(place.folder, { recursive: true, withFileTypes: true })) {
    const file = join(entry.parentPath, entry.name);
    if (/\.(so|a|dylib|dll)$/.test(entry.name))
      throw new Error(
        `The library ${name} has a C part, ${entry.name}, which a page does not have.`,
      );
    if (entry.isDirectory() || !/\.(ttc|ipkg|js|ss)$/.test(entry.name)) continue;
    files.set(relative(place.dir, file), readFileSync(file));
    // `<format>/Data/Vect.ttc`
    const module = /^\d+\/(.+)\.ttc$/.exec(relative(place.folder, file))?.[1];
    if (module === undefined) continue;
    const owner = owners.get(module);
    if (owner !== undefined)
      throw new Error(
        `The module ${module.replaceAll("/", ".")} is in ${owner} and in ${name}: a document can import only one.`,
      );
    owners.set(module, name);
  }
  for (const need of needsOf(join(place.folder, `${name}.ipkg`))) add(need, name);
}
for (const name of ["support", "prelude", "base", ...packages]) add(name);

mkdirSync(out, { recursive: true });
const sorted = [...files].sort(([a], [b]) => (a < b ? -1 : 1));
writeFileSync(join(out, "libraries.bin"), Buffer.concat(sorted.map(([, bytes]) => bytes)));
writeFileSync(
  join(out, "libraries.json"),
  JSON.stringify({ files: sorted.map(([path, bytes]) => [path, bytes.length]), packages }),
);
