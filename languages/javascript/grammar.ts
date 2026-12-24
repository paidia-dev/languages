/**
 * Writes the JavaScript or the TypeScript TextMate grammar from Shiki's `@shikijs/langs`
 * (MIT; the grammars are Microsoft's TypeScript-TmLanguage, MIT), a rule of it written another
 * way (grammar-rules.ts), with Shiki's licence, run in the repository's node_modules by modules/languages/javascript.nix and
 * modules/languages/typescript.nix:
 *
 *   node languages/javascript/grammar.ts <out-dir> javascript|typescript
 *
 * Writes `<id>.tmLanguage.json` and `LICENSE.grammar`.
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withRules } from "../grammar-rules.ts";
import { JSDOC } from "./grammar-rules.ts";

const [out, id] = process.argv.slice(2);
if (!out || (id !== "javascript" && id !== "typescript"))
  throw new Error("usage: grammar.ts <out-dir> javascript|typescript");
mkdirSync(out, { recursive: true });

const module = (await import(`@shikijs/langs/${id}`)) as { default: { scopeName: string }[] };
const [grammar] = module.default;
if (module.default.length !== 1 || !grammar) throw new Error(`${id}: expected one grammar`);
writeFileSync(join(out, `${id}.tmLanguage.json`), `${JSON.stringify(withRules(grammar, JSDOC))}\n`);
console.log(`${id}: ${grammar.scopeName}`);
copyFileSync(
  join(import.meta.dirname, "../../node_modules/@shikijs/langs/LICENSE"),
  join(out, "LICENSE.grammar"),
);
