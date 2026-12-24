/**
 * A rule of Microsoft's grammars of JavaScript and TypeScript (MIT) in a form that the framework
 * compiles (../grammar-rules.ts). It matches the same.
 */
import type { Changes } from "../grammar-rules.ts";

/** An optional parameter of a JSDoc comment, `[name=value]`, whose value `parts` are read as. */
const parameter = (parts: string) =>
  String.raw`(\[)\s*[$\w]+(?:(?:\[])?\.[$\w]+)*(?:\s*(=)\s*(${parts}))?\s*(?:(])((?:[^*\s]|\*[^/\s])+)?|(?=\*/))`;
const PART = String.raw`"(?:\*(?!/)|\\(?!")|[^*\\])*?"|'(?:\*(?!/)|\\(?!')|[^*\\])*?'|\[(?:\*(?!/)|[^*])*?]|(?:\*(?!/)|\s(?!\s*])|\[.*?(?:]|(?=\*/))|[^]*\[\s])*`;

export const JSDOC: Changes = {
  // `(?>…)`, whose match is final, as a capture that a lookahead holds: the fourth.
  [parameter(`(?>${PART})*`)]: ({ captures = {}, ...rule }) => {
    const { 4: end, 5: wrong, ...before } = captures;
    return {
      ...rule,
      match: parameter(String.raw`(?:(?=(${PART}))\4)*`),
      captures: { ...before, 5: end, 6: wrong },
    };
  },
};
