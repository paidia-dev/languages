/**
 * Writes the Gleam TextMate grammar from Shiki's `@shikijs/langs` (MIT),
 * run by modules/languages/gleam.nix in the repository's
 * node_modules:
 *
 *   node languages/gleam/grammar.ts <out-dir>
 *
 * Writes `gleam.tmLanguage.json`.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2];
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

const module = (await import("@shikijs/langs/gleam")) as { default: { scopeName: string }[] };
const [grammar] = module.default;
if (module.default.length !== 1 || !grammar) throw new Error("gleam: expected one grammar");
writeFileSync(join(out, "gleam.tmLanguage.json"), `${JSON.stringify(grammar)}\n`);
console.log(`gleam: ${grammar.scopeName}`);
