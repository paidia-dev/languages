/**
 * Writes `library-names.json`, what the editor knows of nixpkgs' `lib` (names.ts): each name with its
 * documentation, which is the comment above its definition, or Nix's own for a builtin that `lib`
 * passes on. Run by modules/languages/nix.nix:
 *
 *   node languages/nix/names-gen.ts <names.nix as JSON> <nix __dump-language> <library-names.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { documentationAt, FUNCTION, type Known, type Names, SET, VALUE } from "./names.ts";

const [names, language, out] = process.argv.slice(2);
if (!names || !language || !out)
  throw new Error("usage: names-gen.ts <names> <language> <library-names.json>");
const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));

type Place = { file: string; line: number } | null;
const parts: Record<string, Record<string, { type: string; at: Place }>> = json(names);
const builtins: Record<string, { doc?: string }> = json(language);

const sources = new Map<string, string[]>();
const source = (file: string): string[] => {
  const lines = sources.get(file) ?? readFileSync(file, "utf8").split("\n");
  sources.set(file, lines);
  return lines;
};

const kindOf = (type: string) => (type === "lambda" ? FUNCTION : type === "set" ? SET : VALUE);

/** The part that `lib` itself takes a name from: `inherit (self.strings) … concatStrings …;`. */
const taken = new Map<string, string>();
const top = Object.values(parts[""] ?? {}).find(({ at }) => at?.file.endsWith("/lib/default.nix"));
const text = top?.at ? source(top.at.file).join("\n") : "";
for (const [, part = "", list = ""] of text.matchAll(/inherit\s*\(self\.(\w+)\)([^;]*);/g))
  for (const name of list.replace(/#.*/g, "").match(/[\w'-]+/g) ?? []) taken.set(name, part);

const library: Names = {};
for (const [part, all] of Object.entries(parts)) {
  const known: Record<string, Known> = {};
  for (const [name, { type, at }] of Object.entries(all)) {
    const from = part === "" ? taken.get(name) : undefined;
    const place = from === undefined ? at : (parts[from]?.[name]?.at ?? at);
    const doc =
      (place && documentationAt(source(place.file), place.line - 1)) || builtins[name]?.doc?.trim();
    known[name] =
      from !== undefined ? [kindOf(type), "", from] : doc ? [kindOf(type), doc] : [kindOf(type)];
  }
  library[part] = known;
}

const { attrsets = {}, lists = {} } = library;
const documented = Object.values(attrsets).filter(([, doc]) => doc).length;
if (documented < 40) throw new Error(`only ${documented} names of lib.attrsets are documented`);
if (!lists["length"]?.[1]) throw new Error("the builtins that lib passes on are not documented");
writeFileSync(out, JSON.stringify(library));
