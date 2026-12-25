/**
 * Writes the shell TextMate grammar from Shiki's `@shikijs/langs` (MIT),
 * run by modules/languages/shell.nix in the repository's
 * node_modules:
 *
 *   node languages/shell/grammar.ts <out-dir>
 *
 * Writes `shell.tmLanguage.json`.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2];
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

const module = (await import("@shikijs/langs/shellscript")) as { default: { scopeName: string }[] };
const [grammar] = module.default;
if (module.default.length !== 1 || !grammar) throw new Error("shell: expected one grammar");
writeFileSync(join(out, "shell.tmLanguage.json"), `${JSON.stringify(grammar)}\n`);
console.log(`shell: ${grammar.scopeName}`);
