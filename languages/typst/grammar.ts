/**
 * Writes the Typst TextMate grammar from Shiki's `@shikijs/langs` (MIT), which took it from
 * tinymist (Apache-2.0, `grammar.LICENSE`). Run by modules/languages/typst.nix in the
 * repository's node_modules:
 *
 *   node languages/typst/grammar.ts <out-dir>
 *
 * Writes `typst.tmLanguage.json` and `typst.tmLanguage.LICENSE`. Shiki's module lists the
 * grammars Typst embeds in raw blocks before Typst's own, which is last; those are other
 * languages' packages, so they are left out and a raw block of another language stays plain.
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2];
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

const module = (await import("@shikijs/langs/typst")) as {
  default: { scopeName: string }[];
};
const grammar = module.default.at(-1);
if (grammar?.scopeName !== "source.typst")
  throw new Error("typst: the last grammar is not Typst's");
// `embeddedLangs` makes Shiki demand those grammars; without it, their includes stay unresolved.
const { embeddedLangs: _embedded, ...own } = grammar as { embeddedLangs?: string[] };
writeFileSync(join(out, "typst.tmLanguage.json"), `${JSON.stringify(own)}\n`);
copyFileSync(join(import.meta.dirname, "grammar.LICENSE"), join(out, "typst.tmLanguage.LICENSE"));
console.log(`typst: ${grammar.scopeName}`);
