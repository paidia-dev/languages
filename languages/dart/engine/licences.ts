/**
 * Writes the licences of what the engine's files are compiled from: those of the packages of the
 * Dart SDK that their dependency lists name, each text once. Run by
 * modules/languages/_dart/engine.nix.
 *
 *   node languages/dart/engine/licences.ts <sdk-dir> <version> <decoder-licence> <v8-licence> \
 *     <dependency-list>... > <out.txt>
 *
 * V8's is the one beside a part of V8 that the SDK holds.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const [sdk, version, decoder, v8, ...lists] = process.argv.slice(2);
if (!sdk || !version || !decoder || !v8 || lists.length === 0)
  throw new Error(
    "usage: licences.ts <sdk-dir> <version> <decoder-licence> <v8-licence> <dependency-list>...",
  );

const directories = new Set<string>();
for (const list of lists)
  for (const [, dir = ""] of readFileSync(list, "utf8").matchAll(
    /((?:third_party\/pkg|pkg)\/[^\s\\]+?)\/lib\//g,
  ))
    directories.add(dir);
if (directories.size === 0) throw new Error("The lists name no package");

/** The SDK's own packages have the licence of the SDK. */
const licence = (dir: string): string => {
  for (let at = dir; at !== "."; at = dirname(at)) {
    const file = join(sdk, at, "LICENSE");
    if (existsSync(file)) return readFileSync(file, "utf8").trim();
    if (at === "third_party/pkg") throw new Error(`${dir} has no licence`);
  }
  return readFileSync(join(sdk, "LICENSE"), "utf8").trim();
};

const texts = new Map<string, string[]>([[licence("sdk"), ["the Dart SDK and its libraries"]]]);
for (const dir of [...directories].sort()) {
  const text = licence(dir);
  texts.set(text, [...(texts.get(text) ?? []), dir]);
}

/** One file of the libraries has another author and says so in its own words. */
const BIG = "sdk/lib/_internal/vm_shared/lib/bigint_patch.dart";
const wu = /\/\*\n( \* Copyright \(c\) 2003-2005 {2}Tom Wu[\s\S]*?)\n \*\//.exec(
  readFileSync(join(sdk, BIG), "utf8"),
)?.[1];
if (!wu) throw new Error(`${BIG} has no notice of its own any more`);
texts.set(wu.replace(/^ \* ?/gm, ""), [BIG]);

/** Two more name whose work a part of them follows, and give no notice of it. */
for (const [file, says, notice] of [
  ["sdk/lib/convert/utf.dart", /based on this decoder by Björn Höhrmann/, decoder],
  ["sdk/lib/_internal/vm_shared/lib/date_patch.dart", /adapted from V8/i, v8],
] as const) {
  if (!says.test(readFileSync(join(sdk, file), "utf8")))
    throw new Error(`${file} no longer names whose work it follows`);
  texts.set(readFileSync(notice, "utf8").trim(), [`a part of ${file}`]);
}

const rule = "-".repeat(80);
console.log(
  `compiler.wasm, server.wasm, platform.dill, library.json and support.json are made from the Dart SDK
${version} (https://github.com/dart-lang/sdk/tree/${version}), with the changes of
the patches in modules/languages/_dart, and from languages/dart/engine, both of
https://github.com/paidia-dev/languages. A compiled program holds parts of the Dart libraries.`,
);
for (const [text, of] of texts) console.log(`\n${rule}\n${of.join("\n")}\n\n${text}`);
