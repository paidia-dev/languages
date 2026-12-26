/**
 * What the package adds to Shiki's Clojure grammar: a character (`\(`, `\newline`, `\u03a9`). The grammar
 * knows none, so a bracket in one counted as a bracket of the code.
 */
import type { Changes } from "../grammar-rules.ts";

export const CLOJURE: Changes = {
  // The first of the constants, which stand at every place of the code.
  [String.raw`(nil)(?=([])}\s]))`]: (rule) => ({
    patterns: [{ match: String.raw`\\(?:\w+|.)`, name: "constant.character.clojure" }, rule],
  }),
};
