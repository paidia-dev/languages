/**
 * Writes the Prolog TextMate grammar from Shiki's `@shikijs/langs` (MIT; the
 * grammar is vsc-prolog's SWI-Prolog grammar, MIT) with a rule for character
 * codes (grammar-rules.ts), run by modules/languages/prolog.nix in the
 * repository's node_modules:
 *
 *   node languages/prolog/grammar.ts <out-dir>
 *
 * Writes `prolog.tmLanguage.json`.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withRules } from "../grammar-rules.ts";
import { PROLOG } from "./grammar-rules.ts";

const out = process.argv[2];
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

const module = (await import("@shikijs/langs/prolog")) as { default: { scopeName: string }[] };
const [grammar] = module.default;
if (module.default.length !== 1 || !grammar) throw new Error("prolog: expected one grammar");
writeFileSync(
  join(out, "prolog.tmLanguage.json"),
  `${JSON.stringify(withRules(grammar, PROLOG))}\n`,
);
console.log(`prolog: ${grammar.scopeName}`);
