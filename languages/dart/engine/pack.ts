/**
 * Writes Dart packages as the workers read them (`Packages` of ../sources.ts): the sources under
 * each one's `lib/`. A directory holds a package as pub.dev has it, with its `pubspec.yaml`. Run by
 * modules/languages/dart.nix, for the packages of a site, and _dart/engine.nix, for our own: with
 * `--start`, the packages that this file starts a program with, under names that only it knows and
 * without the comments that no one reads.
 *
 *   node languages/dart/engine/pack.ts <out.json> [--start <file>] [<name>=]<package-dir>...
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OURS, PACKAGES } from "../places.ts";
import type { Packages } from "../sources.ts";
import { uncommented } from "./comments.ts";

const [out, ...rest] = process.argv.slice(2);
if (!out) throw new Error("usage: pack.ts <out.json> [--start <file>] [<name>=]<package-dir>...");
const start = rest[0] === "--start" ? rest.splice(0, 2)[1] : undefined;

const prefix = start ? OURS : "";
/** A text that calls the packages by the names they have here. */
const renamed = (text: string): string =>
  found.packages.reduce((text, { name }) => {
    const known = name.slice(prefix.length);
    return text.replaceAll(new RegExp(`(?<=['"]package:)${known}/`, "g"), `${name}/`);
  }, uncommented(text));

const found: Packages = { files: {}, packages: [] };
for (const given of rest) {
  const [, called, dir = ""] = /^(?:([^=/]+)=)?(.*)$/.exec(given) ?? [];
  const who = called ?? dir;
  const fail = (why: string): never => {
    throw new Error(`The Dart package ${who}: ${why}`);
  };
  if (!existsSync(join(dir, "pubspec.yaml"))) fail("it has no pubspec.yaml");
  const pubspec = readFileSync(join(dir, "pubspec.yaml"), "utf8");
  const name = /^name: *["']?(\w+)/m.exec(pubspec)?.[1] ?? fail("its pubspec.yaml has no name");
  if (called !== undefined && called !== name) fail(`its pubspec.yaml calls it ${name}`);
  if (found.packages.some((p) => p.name === prefix + name)) fail(`the name ${name} is taken twice`);
  const languageVersion =
    /^ {2}sdk: *["']?[\^>=]*\s*(\d+\.\d+)/m.exec(pubspec)?.[1] ??
    fail("its pubspec.yaml does not say which version of Dart it is for (environment: sdk:)");
  if (!existsSync(join(dir, "lib"))) fail("it has no directory lib/");
  for (const file of (readdirSync(join(dir, "lib"), { recursive: true }) as string[]).sort())
    if (file.endsWith(".dart"))
      found.files[`${PACKAGES}${prefix}${name}/${file}`] = readFileSync(
        join(dir, "lib", file),
        "utf8",
      );
  found.packages.push({ name: prefix + name, languageVersion });
}
if (start)
  for (const [path, text] of Object.entries(found.files)) found.files[path] = renamed(text);
writeFileSync(
  out,
  JSON.stringify(start ? { start: renamed(readFileSync(start, "utf8")), ...found } : found),
);
