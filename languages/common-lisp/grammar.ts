/**
 * Writes the package's grammar: Shiki's Common Lisp grammar (MIT), with its licence. Run by
 * modules/languages/common-lisp.nix.
 *
 *   node languages/common-lisp/grammar.ts <out-dir>
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2];
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

const module = (await import("@shikijs/langs/common-lisp")) as {
  default: { scopeName: string }[];
};
const [grammar] = module.default;
if (module.default.length !== 1 || !grammar) throw new Error("common-lisp: expected one grammar");
writeFileSync(join(out, "common-lisp.tmLanguage.json"), `${JSON.stringify(grammar)}\n`);
console.log(`common-lisp: ${grammar.scopeName}`);
copyFileSync(
  join(import.meta.dirname, "../../node_modules/@shikijs/langs/LICENSE"),
  join(out, "LICENSE.grammar"),
);
