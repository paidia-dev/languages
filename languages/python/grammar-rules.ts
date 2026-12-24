/**
 * Rules of MagicPython's grammar (MIT) in a form that the framework compiles (../grammar-rules.ts).
 * They match the same, but for a string on the line after a `\`, which is no docstring (docs/plan.md L73).
 */
import type { Changes, Rule } from "../grammar-rules.ts";

const STRING = String.raw`\s*[Rr]?('''|"""|["'])`;

export const PYTHON: Changes = {
  // The end of a string in three quotes: a reference to them. `()` changes nothing of what it matches.
  // The compiled form finds the expression of such an end by the text around the reference, and
  // without it would take any pattern between brackets for this one.
  ...Object.fromEntries(
    [1, 2, 3, 4].map((group) => [
      `(\\${group})`,
      (rule: Rule) => ({ ...rule, end: `(\\${group})()` }),
    ]),
  ),
  // `\s*+` gives no space back, so none may follow.
  [String.raw`#\s*(type:)\s*+(?!$|#)`]: (rule) => ({
    ...rule,
    begin: String.raw`#\s*(type:)\s*(?!\s|$|#)`,
  }),
  // The prompt of a doctest, at the start of a line or right after the quotes: a rule for each.
  [String.raw`(?:^|\G)\s*((?:>>>|\.\.\.)\s)(?=\s*\S)`]: ({ match: _, ...rule }) => ({
    patterns: ["^", String.raw`\G`].map((start) => ({
      ...rule,
      match: String.raw`${start}\s*((?:>>>|\.\.\.)\s)(?=\s*\S)`,
    })),
  }),
  // A `\` at the end of a line, and strings on the next. The rule does not end where it began,
  // which `\G` said and now the text between the `\` and the next line does.
  [String.raw`(\\)\s*$\n?`]: (rule) => ({
    ...rule,
    begin: String.raw`(\\)(\s*$\n?)`,
    end: String.raw`(?=^\s*$)|(?!(${STRING})|(?<=\\\2)$)`,
  }),
};
