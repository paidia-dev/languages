/**
 * Writes the sources of Dart's libraries as the language server reads them (./server.dart): a JSON
 * object of texts by path under `/sdk`, with the libraries a program here can import. Run by
 * modules/languages/_dart/engine.nix.
 *
 *   node languages/dart/engine/library.ts <sdk-dir> <version> <out.json>
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { uncommented } from "./comments.ts";

const [sdk, version, out] = process.argv.slice(2);
if (!sdk || !version || !out) throw new Error("usage: library.ts <sdk-dir> <version> <out.json>");

/** The directories of `sdk/lib`. The last three are what the public ones are made of. */
const LIBRARIES = [
  "async",
  "collection",
  "convert",
  "core",
  "developer",
  "io",
  "isolate",
  "math",
  "typed_data",
  "_http",
  "concurrent",
  "internal",
];
const LIST = "lib/_internal/sdk_library_metadata/lib/libraries.dart";
const EXPERIMENTS = "lib/_internal/allowed_experiments.json";

const files: Record<string, string> = {};
const read = (path: string) => readFileSync(join(sdk, "sdk", path), "utf8");
for (const library of LIBRARIES)
  for (const file of readdirSync(join(sdk, "sdk/lib", library), { recursive: true }) as string[])
    if (file.endsWith(".dart"))
      files[`/sdk/lib/${library}/${file}`] = uncommented(read(`lib/${library}/${file}`));
files[`/sdk/${EXPERIMENTS}`] = read(EXPERIMENTS);
files["/sdk/version"] = `${version}\n`;

/** The SDK's list of its libraries, without the entries of those that are not here. */
const kept: string[] = [];
files[`/sdk/${LIST}`] = read(LIST).replace(
  /^ {2}'(\w+)': const LibraryInfo\(\n {4}'([^']+)',[\s\S]*?^ {2}\),\n/gm,
  (entry, name: string, path: string) => {
    if (!files[`/sdk/lib/${path}`]) return "";
    kept.push(name);
    return entry;
  },
);
if (!kept.includes("core") || kept.includes("html"))
  throw new Error(`The SDK's list of libraries is not as expected: ${kept.join(" ")}`);
writeFileSync(out, JSON.stringify(files));
console.log(`${Object.keys(files).length} files: ${kept.join(" ")}`);
