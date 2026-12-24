/**
 * Writes the Python TextMate grammar from Shiki's `@shikijs/langs` (MIT; the
 * grammar is MagicPython's, MIT), a few rules of it written another way (grammar-rules.ts),
 * with Shiki's licence, run by modules/languages/python.nix in the repository's node_modules:
 *
 *   node languages/python/grammar.ts <out-dir>
 *
 * Writes `python.tmLanguage.json` and `LICENSE.grammar`.
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withRules } from "../grammar-rules.ts";
import { PYTHON } from "./grammar-rules.ts";

const out = process.argv[2];
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

const module = (await import("@shikijs/langs/python")) as { default: { scopeName: string }[] };
const [grammar] = module.default;
if (module.default.length !== 1 || !grammar) throw new Error("python: expected one grammar");
writeFileSync(
  join(out, "python.tmLanguage.json"),
  `${JSON.stringify(withRules(grammar, PYTHON))}\n`,
);
console.log(`python: ${grammar.scopeName}`);
copyFileSync(
  join(import.meta.dirname, "../../node_modules/@shikijs/langs/LICENSE"),
  join(out, "LICENSE.grammar"),
);
