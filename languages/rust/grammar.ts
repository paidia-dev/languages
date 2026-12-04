/**
 * Writes the Rust TextMate grammar from Shiki's `@shikijs/langs` (MIT), with
 * Shiki's licence, run by modules/languages/rust.nix in the repository's
 * node_modules:
 *
 *   node languages/rust/grammar.ts <out-dir>
 *
 * Writes `rust.tmLanguage.json` and `rust.tmLanguage.LICENSE`.
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2];
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

const module = (await import("@shikijs/langs/rust")) as { default: { scopeName: string }[] };
const [grammar] = module.default;
if (module.default.length !== 1 || !grammar) throw new Error("rust: expected one grammar");
writeFileSync(join(out, "rust.tmLanguage.json"), `${JSON.stringify(grammar)}\n`);
copyFileSync(
  join(import.meta.dirname, "../../node_modules/@shikijs/langs/LICENSE"),
  join(out, "rust.tmLanguage.LICENSE"),
);
console.log(`rust: ${grammar.scopeName}`);
