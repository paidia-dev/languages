/**
 * Writes the TextMate grammar of Fortran's free form from Shiki's `@shikijs/langs` (MIT; the
 * grammar is the Modern Fortran extension's for VS Code, MIT), with Shiki's licence, run in the
 * repository's node_modules by modules/languages/fortran.nix:
 *
 *   node languages/fortran/grammar.ts <out-dir>
 *
 * Writes `fortran.tmLanguage.json` and `LICENSE.grammar`.
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [out] = process.argv.slice(2);
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

const module = (await import("@shikijs/langs/fortran-free-form")) as {
  default: { scopeName: string }[];
};
const [grammar] = module.default;
if (module.default.length !== 1 || grammar?.scopeName !== "source.fortran.free")
  throw new Error("fortran: expected one grammar, source.fortran.free");
writeFileSync(join(out, "fortran.tmLanguage.json"), `${JSON.stringify(grammar)}\n`);
copyFileSync(
  join(import.meta.dirname, "../../node_modules/@shikijs/langs/LICENSE"),
  join(out, "LICENSE.grammar"),
);
