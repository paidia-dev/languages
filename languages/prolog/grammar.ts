/**
 * Writes the Prolog TextMate grammar from Shiki's `@shikijs/langs` (MIT; the
 * grammar is vsc-prolog's SWI-Prolog grammar, MIT), with Shiki's licence, run by
 * modules/languages/prolog.nix in the repository's node_modules:
 *
 *   node languages/prolog/grammar.ts <out-dir>
 *
 * Writes `prolog.tmLanguage.json` and `LICENSE.grammar`.
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2];
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

const module = (await import("@shikijs/langs/prolog")) as { default: { scopeName: string }[] };
const [grammar] = module.default;
if (module.default.length !== 1 || !grammar) throw new Error("prolog: expected one grammar");
writeFileSync(join(out, "prolog.tmLanguage.json"), `${JSON.stringify(grammar)}\n`);
console.log(`prolog: ${grammar.scopeName}`);
copyFileSync(
  join(import.meta.dirname, "../../node_modules/@shikijs/langs/LICENSE"),
  join(out, "LICENSE.grammar"),
);
