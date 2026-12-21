/**
 * Writes `instructions.json`, every instruction of the WebAssembly standard
 * with its type, its opcode, its edition and one line on what it does: the
 * hover and the completion of the package. The table is the standard's own
 * (spec-index.ts), the lines are this package's (summaries.ts). Run by
 * modules/languages/wat.nix:
 *
 *   node languages/wat/instructions.ts <index-instructions.py> <macros.def> <out.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { summarise } from "./summaries.ts";
import type { Entry } from "./instruction.ts";
import { readIndex, readMacros } from "./spec-index.ts";

const [index, macros, out] = process.argv.slice(2);
if (!index || !macros || !out)
  throw new Error("usage: instructions.ts <index-instructions.py> <macros.def> <out.json>");

const read = readIndex(readFileSync(index, "utf8"), readMacros(readFileSync(macros, "utf8")));
// WebAssembly 3.0 has 496 names: far fewer means the table's form has changed.
if (read.length < 490) throw new Error(`only ${read.length} instructions in ${index}`);
const entries = read.map((instruction): Entry => {
  const summary = summarise(instruction.name);
  if (summary === undefined) throw new Error(`no line for ${instruction.name} (summaries.ts)`);
  // The table's row leaves out the label.
  const label = instruction.name.startsWith("br_on_cast") ? "l " : "";
  return { ...instruction, immediates: label + instruction.immediates, summary };
});
writeFileSync(out, `${JSON.stringify(entries)}\n`);
console.log(`${entries.length} instructions`);
