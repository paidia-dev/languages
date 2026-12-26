/**
 * Writes `library.json`: the files of source text that a program can `require`, by name. Run by
 * modules/languages/forth.nix:
 *
 *   node languages/forth/library.ts <out.json> <file>...
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

const [out, ...files] = process.argv.slice(2);
if (!out || files.length === 0) throw new Error("usage: library.ts <out.json> <file>...");
// Nix puts a hash before the name of a file of its own.
const name = (path: string) => basename(path).replace(/^[0-9a-z]{32}-/, "");
writeFileSync(
  out,
  JSON.stringify(Object.fromEntries(files.map((path) => [name(path), readFileSync(path, "utf8")]))),
);
