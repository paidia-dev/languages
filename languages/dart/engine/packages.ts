/**
 * Writes `.dart_tool/package_config.json` of a source tree of the Dart SDK: where each package is
 * that ours needs. The SDK's own tool for it (tools/generate_package_config.dart) wants every
 * package the SDK checks out; this one only those our entries depend on, found by their pubspecs.
 * Run by modules/languages/_dart/engine.nix.
 *
 *   node languages/dart/engine/packages.ts <sdk-dir> <package>...
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [sdk, ...wanted] = process.argv.slice(2);
if (!sdk || wanted.length === 0) throw new Error("usage: packages.ts <sdk-dir> <package>...");

const pubspec = (dir: string) => readFileSync(join(sdk, dir, "pubspec.yaml"), "utf8");

/** The lines under a key of the first level of a pubspec. */
function section(text: string, key: string): string[] {
  const lines = text.split("\n");
  const from = lines.indexOf(`${key}:`) + 1;
  if (from === 0) return [];
  const length = lines.slice(from).findIndex((line) => /^[^\s#]/.test(line));
  return lines.slice(from, length < 0 ? undefined : from + length);
}

const first = (text: string, pattern: RegExp, what: string): string => {
  const found = pattern.exec(text)?.[1];
  if (found === undefined) throw new Error(`${what} is not in the pubspec`);
  return found;
};

/** Where each package is: the workspace's members, and what the root says of the others. */
const places = new Map<string, string>();
const root = pubspec(".");
for (const line of section(root, "workspace")) {
  const dir = /^ {2}- (\S+)/.exec(line)?.[1];
  if (dir) places.set(first(pubspec(dir), /^name: *(\S+)/m, "a name"), dir);
}
let name = "";
for (const line of section(root, "dependency_overrides")) {
  name = /^ {2}(\w+):/.exec(line)?.[1] ?? name;
  const dir = /^ {4}path: (\S+)/.exec(line)?.[1];
  if (dir) places.set(name, dir);
}

const packages = new Map<string, object>();
const todo = [...wanted];
for (let next = todo.pop(); next !== undefined; next = todo.pop()) {
  if (packages.has(next)) continue;
  const dir = places.get(next);
  if (dir === undefined) throw new Error(`The SDK does not say where the package ${next} is`);
  const text = pubspec(dir);
  packages.set(next, {
    name: next,
    rootUri: `../${dir}`,
    packageUri: "lib/",
    languageVersion: first(text, /^ {2}sdk: *['"]?[\^>=]*(\d+\.\d+)/m, "a version of Dart"),
  });
  for (const line of section(text, "dependencies")) {
    const dependency = /^ {2}(\w+):/.exec(line)?.[1];
    if (dependency) todo.push(dependency);
  }
}
mkdirSync(join(sdk, ".dart_tool"), { recursive: true });
writeFileSync(
  join(sdk, ".dart_tool/package_config.json"),
  `${JSON.stringify({ configVersion: 2, packages: [...packages.values()] }, null, 1)}\n`,
);
console.log([...packages.keys()].sort().join(" "));
