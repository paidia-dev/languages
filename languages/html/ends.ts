/**
 * The ends of the rules of a stylesheet: a `}` that is missing, and a `;` after one. The language
 * service names the first at the end of the text, far from the rule, and lets the second pass, for
 * which a browser drops the rule that comes next.
 */
import type { Finding } from "./values.ts";

const SKIPPED = /\/\*.*?(?:\*\/|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?/gs;

/** The text with blanks for its comments and strings, each place where it was. */
export const bare = (css: string): string =>
  css.replace(SKIPPED, (it) => it.replace(/[^\n]/g, " "));

/** Where the rule or the declaration begins that goes on at `at`, in a text without its comments. */
export function startOf(plain: string, at: number): number {
  const before = plain.slice(0, at);
  const start = Math.max(...["{", "}", ";"].map((sign) => before.lastIndexOf(sign))) + 1;
  return start + Math.max(0, before.slice(start).search(/\S/));
}

/**
 * The blocks in which Chromium and WebKit drop the rule after a `;` as at the top. Firefox keeps it, and all three do
 * in `@scope` and wherever a style rule is around it (tried in versions 159, 27.2 and 159).
 */
const RULES_ALONE = /^@(?:media|supports|layer|container|(?:-\w+-)?keyframes)\b/i;

export function checkEnds(css: string): Finding[] {
  const plain = bare(css);
  const found: Finding[] = [];
  const open: { from: number; brace: number; rulesAlone: boolean }[] = [];
  for (const { 0: sign, index } of plain.matchAll(/\{|\}(?:\s*;)?/g)) {
    const around = open.at(-1)?.rulesAlone ?? true;
    if (sign === "{") {
      const from = startOf(plain, index);
      const rulesAlone = around && RULES_ALONE.test(plain.slice(from, index));
      open.push({ from, brace: index, rulesAlone });
      continue;
    }
    open.pop();
    if (!sign.endsWith(";") || !(open.at(-1)?.rulesAlone ?? true)) continue;
    const to = index + sign.length;
    const who = open.length > 0 ? "some browsers ignore" : "the browser ignores";
    const message = `No ; may stand after a rule: ${who} the rule that follows it.`;
    found.push({ from: to - 1, to, message, severity: 2 });
  }
  for (const { from, brace } of open.slice(0, 20)) {
    // The declarations of an attribute, whose rule regions.ts makes.
    if (plain.slice(from, brace) === "__") continue;
    const message = "This rule does not end: } is missing.";
    found.push({ from, to: brace + 1, message, severity: 1 });
  }
  return found;
}
