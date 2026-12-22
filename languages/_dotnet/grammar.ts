/**
 * Writes the TextMate grammar of C# or F# from Shiki's `@shikijs/langs` (MIT; the grammars are
 * dotnet/csharp-tmLanguage's and Ionide's, both MIT), with Shiki's licence, run in the repository's
 * node_modules by modules/languages/_dotnet/default.nix:
 *
 *   node languages/_dotnet/grammar.ts <csharp|fsharp> <out-dir>
 *
 * Writes `<id>.tmLanguage.json` and `LICENSE.grammar`. F#'s embeds Markdown for documentation
 * comments, which is left out: they are comments.
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [id, out] = process.argv.slice(2);
if (!id || !out) throw new Error("usage: grammar.ts <csharp|fsharp> <out-dir>");
mkdirSync(out, { recursive: true });

interface Grammar {
  scopeName: string;
  embeddedLangs?: string[];
  embeddedLangsLazy?: string[];
}
const scope = { csharp: "source.cs", fsharp: "source.fsharp" }[id];
const module = (await import(`@shikijs/langs/${id}`)) as { default: Grammar[] };
const grammar = module.default.find((one) => one.scopeName === scope);
if (!grammar) throw new Error(`${id}: expected the grammar ${scope}`);
const { embeddedLangs: _, embeddedLangsLazy: __, ...own } = grammar;
writeFileSync(join(out, `${id}.tmLanguage.json`), `${JSON.stringify(own)}\n`);
copyFileSync(
  join(import.meta.dirname, "../../node_modules/@shikijs/langs/LICENSE"),
  join(out, "LICENSE.grammar"),
);
