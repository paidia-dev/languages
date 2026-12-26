/**
 * What the package adds to Shiki's Prolog grammar: the code of a character (`0'(`, `0'\n`, `0'''`). The
 * grammar knows none, so a bracket in one counted as a bracket of the code, and a quote began an atom.
 */
import type { Changes, Rule } from "../grammar-rules.ts";

const CHARACTER: Rule = {
  match: String.raw`(?<![0-9A-Z_a-z])0'(?:''|\\(?:x[0-9A-Fa-f]+\\?|u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}|[0-7]+\\?|.)|.)`,
  name: "constant.character.prolog",
};
const before = (rule: Rule): Rule => ({ patterns: [CHARACTER, rule] });

export const PROLOG: Changes = {
  // The numbers, in a clause.
  [String.raw`(?<![/A-Za-z])(\d+|(\d+\.\d+))`]: before,
  // The rules outside a clause (`?- X = 0'(.`), which stand after a `->` too.
  [String.raw`(?<=:-)\s*`]: before,
};
