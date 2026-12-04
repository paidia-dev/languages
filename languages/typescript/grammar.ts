/**
 * Writes the JavaScript and TypeScript TextMate grammars from Shiki's
 * `@shikijs/langs` (MIT; the grammars are Microsoft's TypeScript-TmLanguage,
 * MIT), with Shiki's licence, run by modules/languages/typescript.nix in the
 * repository's node_modules:
 *
 *   node languages/typescript/grammar.ts <out-dir>
 *
 * Writes `<id>.tmLanguage.json` for each language and `LICENSE.grammar`.
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2];
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

for (const id of ["javascript", "typescript"]) {
  const module = (await import(`@shikijs/langs/${id}`)) as { default: { scopeName: string }[] };
  const [grammar] = module.default;
  if (module.default.length !== 1 || !grammar) throw new Error(`${id}: expected one grammar`);
  writeFileSync(join(out, `${id}.tmLanguage.json`), `${JSON.stringify(grammar)}\n`);
  console.log(`${id}: ${grammar.scopeName}`);
}
copyFileSync(
  join(import.meta.dirname, "../../node_modules/@shikijs/langs/LICENSE"),
  join(out, "LICENSE.grammar"),
);
