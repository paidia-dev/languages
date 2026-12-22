/**
 * Writes the TextMate grammar of Erlang or of Elixir from Shiki's `@shikijs/langs` (MIT), which
 * took them from erlang-ls/grammar and from expert-lsp's vscode-expert (both Apache-2.0, as OTP
 * and Elixir: the package carries that licence once). Run by modules/languages/erlang.nix and
 * elixir.nix in the repository's node_modules:
 *
 *   node languages/erlang/grammar.ts <out-dir> erlang|elixir
 *
 * Writes `<language>.tmLanguage.json`. Shiki's module lists the grammars a language embeds
 * (Markdown in Erlang's documentation, HTML in Elixir's templates) before its own, which is
 * last; they are left out, so that such text stays plain.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [out, language] = process.argv.slice(2);
if (!out || !language) throw new Error("usage: grammar.ts <out-dir> <language>");
mkdirSync(out, { recursive: true });

const module = (await import(`@shikijs/langs/${language}`)) as {
  default: { scopeName: string }[];
};
const grammar = module.default.at(-1);
if (grammar?.scopeName !== `source.${language}`)
  throw new Error(`${language}: the last grammar is not its own`);
// `embeddedLangs` makes Shiki demand those grammars; without it, their includes stay unresolved.
const { embeddedLangs: _embedded, ...own } = grammar as { embeddedLangs?: string[] };
writeFileSync(join(out, `${language}.tmLanguage.json`), `${JSON.stringify(own)}\n`);
console.log(`${language}: ${grammar.scopeName}`);
