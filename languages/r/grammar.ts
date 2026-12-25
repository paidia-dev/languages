/**
 * Writes the R TextMate grammar from Shiki's `@shikijs/langs` (MIT; the grammar is REditorSupport's, MIT),
 * run in the repository's node_modules by modules/languages/r.nix:
 *
 *   node languages/r/grammar.ts <out-dir>
 *
 * Writes `r.tmLanguage.json`.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [out] = process.argv.slice(2);
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

const module = (await import("@shikijs/langs/r")) as unknown as {
  default: { scopeName: string }[];
};
const grammar = module.default.find((g) => g.scopeName === "source.r");
if (!grammar) throw new Error("r: no grammar source.r");
writeFileSync(join(out, "r.tmLanguage.json"), `${JSON.stringify(grammar)}\n`);
