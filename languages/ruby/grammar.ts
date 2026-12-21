/**
 * Writes the Ruby TextMate grammar from Shiki's `@shikijs/langs` (MIT; the grammar is Ruby LSP's,
 * MIT), with Shiki's licence, run in the repository's node_modules by modules/languages/ruby.nix:
 *
 *   node languages/ruby/grammar.ts <out-dir>
 *
 * Writes `ruby.tmLanguage.json` and `LICENSE.grammar`. The grammars it embeds for heredocs in other
 * languages (HTML, SQL, C++ and more, two megabytes) are left out: such a heredoc is a string.
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [out] = process.argv.slice(2);
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

const module = (await import("@shikijs/langs/ruby")) as {
  default: { scopeName: string; embeddedLangs?: string[]; embeddedLangsLazy?: string[] }[];
};
const grammar = module.default.find((g) => g.scopeName === "source.ruby");
if (!grammar) throw new Error("ruby: expected the grammar source.ruby");
const { embeddedLangs: _, embeddedLangsLazy: __, ...own } = grammar;
writeFileSync(join(out, "ruby.tmLanguage.json"), `${JSON.stringify(own)}\n`);
copyFileSync(
  join(import.meta.dirname, "../../node_modules/@shikijs/langs/LICENSE"),
  join(out, "LICENSE.grammar"),
);
