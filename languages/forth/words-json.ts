/**
 * Writes `words.json`, Gforth's words with their stack effects and a line on
 * each (table.ts), for the editor. Run by modules/languages/forth.nix:
 *
 *   node languages/forth/words-json.ts <directory of gforth.wasm> <Gforth's source> <out.json>
 */
import { writeFileSync } from "node:fs";
import { readGforth } from "./read.ts";
import { readWords } from "./table.ts";

const [built, source, out] = process.argv.slice(2);
if (!built || !source || !out)
  throw new Error("usage: words-json.ts <directory of gforth.wasm> <Gforth's source> <out.json>");
const words = readWords(readGforth(built), source);
writeFileSync(out, `${JSON.stringify(words)}\n`);
console.log(`${words.words.length} words with a text, ${words.others.length} without`);
