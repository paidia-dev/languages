/**
 * Writes the TextMate grammar of D2 from Shiki's `@shikijs/langs` (MIT; the grammar is the D2
 * extension's for VS Code, MIT), run in the repository's node_modules by modules/languages/d2.nix:
 *
 *   node languages/d2/grammar.ts <out-dir>
 *
 * Writes `d2.tmLanguage.json`. A block of Markdown or code is coloured as one text: the grammars that
 * it would take from other languages are left out, as they are many times larger than this one.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [out] = process.argv.slice(2);
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

const module = (await import("@shikijs/langs/d2")) as { default: { scopeName: string }[] };
const grammar = module.default.find(({ scopeName }) => scopeName === "source.d2");
if (!grammar) throw new Error("d2: no grammar source.d2");

const others = /^(?:source|text)\.(?!d2$)/;
let left = 0;
const own = JSON.stringify({ ...grammar, embeddedLangs: undefined }, (_key, value) => {
  if (!Array.isArray(value)) return value;
  const kept = value.filter((rule) => !others.test(rule?.include ?? ""));
  left += value.length - kept.length;
  return kept;
});
if (left !== 5) throw new Error(`d2: ${left} rules of other languages, not 5`);
writeFileSync(join(out, "d2.tmLanguage.json"), `${own}\n`);
