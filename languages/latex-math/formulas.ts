/**
 * Reads a text of LaTeX formulas with Temml. A blank line ends a formula, and a comment above one is its name.
 * The dollar signs or \[ \] around a formula may stay. A paragraph of definitions alone holds for the formulas
 * below it. Temml says what is wrong and where; here it is put in plain words.
 */
import { type Diagnostic, positionAt } from "@paidia/protocol";
// `\ce` and `\pu`, for chemistry and units, which it adds to Temml's commands.
import "temml/contrib/mhchem/mhchem.js";
import temml from "temml/temml.js";

export interface Formula {
  /** What the comment above it says, or an empty text. */
  name: string;
  mathml: string;
  range: Diagnostic["range"];
}

export interface Reading {
  formulas: Formula[];
  faults: Diagnostic[];
}

/** The elements of MathML that a page draws (the framework's docs/protocol.md, "Formulas"), of those Temml writes. */
const DRAWN =
  /^(?:math|m(?:row|i|n|o|s|text|space|frac|sqrt|root|style|error|padded|phantom|su[bp]|subsup|under|over|underover|multiscripts|prescripts|table|t[rd]))$/;
/** Commands for colours, lines and sizes, which a page takes from no formula. */
const PLAIN =
  /\\(?:[bx]?cancel(?:to)?|sout|boxed|fbox|f?colorbox|(?:text)?color|h(?:dash)?line|phase|longdiv|tiny|scriptsize|footnotesize|small|[lL]arge|LARGE|[hH]uge)(?![a-zA-Z])/g;

/** A formula as the page draws it: an element that it does not take is a plain row there, and no class counts. */
export const drawn = (mathml: string) =>
  mathml
    .replace(/<(\/?)([a-z]+)\b[^>]*>/g, (tag, close, name) =>
      DRAWN.test(name) ? tag : /^(?:span|a)$/.test(name) ? "" : `<${close}mrow>`,
    )
    .replace(/<mtd class="tml-(left|right)"/g, '<mtd columnalign="$1"')
    .replace("<math ", '<math displaystyle="true" ');

/** Temml's MathML without what the speech engine takes for a part of the formula and calls "empty". */
const clean = (mathml: string) =>
  mathml
    // One character for ∉: Temml writes two, of which only ∈ is read.
    .normalize("NFC")
    .replace(/<mtext>\s+<\/mtext>/g, '<mspace width="0.33em"></mspace>')
    .replace(/<mo[^>]*><\/mo>/g, "<mrow></mrow>")
    // The margins of `align` and `equation`, one with the place of a number that Temml leaves to a page's style.
    .replace(
      /<mtd[^>]*width:50%[^>]*>(?:<mtext><span class="tml-eqn"><\/span><\/mtext>)?<\/mtd>/g,
      "",
    );

interface Place {
  start: number;
  end: number;
}

const CLOSE: Record<string, string> = {
  "{": "}",
  "[": "]",
  "\\left": "\\right",
  "\\begin": "\\end",
};
/** The last `open` that nothing closes. */
function unclosed(tex: string, open: string): Place | undefined {
  const found: Place[] = [];
  for (const { 0: token, index } of tex.matchAll(/%.*|\\begin\{[^}]*\}|\\[a-zA-Z]+|\\.|[{}[\]]/g)) {
    if (token === open || (open === "\\begin" && token.startsWith("\\begin{")))
      found.push({ start: index, end: index + token.length });
    else if (token === CLOSE[open]) found.pop();
  }
  return found.at(-1);
}

/** Temml's messages in the words of who writes the formula. `open`: what is meant is the last one left open. */
const WORDS: [RegExp, (...parts: string[]) => string, open?: string][] = [
  [/expected '\}'/i, () => "This { has no } after it.", "{"],
  [/expected '\]'/i, () => "This [ has no ] after it.", "["],
  [/Expected '\\right'/, () => "This \\left has no \\right after it.", "\\left"],
  [/Expected & or/, () => "This \\begin has no \\end after it.", "\\begin"],
  [/got '\}'/, () => "This } has no { before it."],
  [/got '&'/, () => "& separates the columns of a table, between a \\begin{…} and its \\end{…}."],
  [/got '\\end'/, () => "This \\end has no \\begin before it."],
  [/got '\\right'/, () => "This \\right has no \\left before it."],
  [/Mismatch: (\S+) matched by (\S+)/, (_, begin, end) => `${begin} is closed by ${end}.`],
  [/Unsupported function name: (\S+)/, (_, name) => `There is no command ${name} here.`],
  [/No such environment: (\S+)/, (_, name) => `There is no environment ${name} here.`],
  [
    /Double superscript/,
    () => "Two exponents at one place. Braces say what belongs together, as in {a^b}^c or a^{b^c}.",
  ],
  [
    /Double subscript/,
    () => "Two indices at one place. Braces say what belongs together, as in a_{b_c} or a_{b,c}.",
  ],
  [/Expected group .* '(\S+)'/, (_, after) => `Something is missing after ${after}.`],
  [/function '\$'/, () => "No $ is needed inside a formula: each paragraph is one."],
  [
    /redefine (\\\w+);/,
    (_, name) => `There is a ${name} already. \\renewcommand gives it another meaning.`,
  ],
  [/Too many expansions/, () => "A command here is defined by itself, without an end."],
];

/** What is wrong with a formula in plain words, with its place. */
function fault(tex: string, { message, position }: { message: string; position?: number }) {
  const last = { start: tex.length - 1, end: tex.length };
  // Temml puts a mark after each character that it means, a space after a command among them.
  const length = Math.max(message.replaceAll(" \u0332", "").split("\u0332").length - 1, 1);
  const named = /\\[a-zA-Z]+/.exec(message)?.[0] ?? "";
  const start = position ?? tex.indexOf(named);
  const place =
    position === undefined
      ? named === "" || start < 0
        ? { start: 0, end: tex.length }
        : { start, end: start + named.length }
      : start < tex.length
        ? { start, end: start + length }
        : last;
  for (const [pattern, words, open] of WORDS) {
    const found = pattern.exec(message);
    if (!found) continue;
    if (!open) return { ...place, message: words(...found) };
    const at = unclosed(tex, open);
    return at
      ? { ...at, message: words(...found) }
      : { ...last, message: "Something is missing at the end, in braces of its own: {…}." };
  }
  const [said = ""] = message.split(/ at (?:position|end of input)/);
  return { ...place, message: `Temml: ${said.trim()}` };
}

export function read(text: string): Reading {
  const formulas: Formula[] = [];
  const faults: Diagnostic[] = [];
  let definitions = "";
  let macros: object = {};
  const range = (from: number, { start, end }: Place) => ({
    start: positionAt(text, from + start),
    end: positionAt(text, from + end),
  });

  for (const { 0: paragraph, index } of text.matchAll(/(?:.*\S.*(?:\n|$))+/g)) {
    const [above = ""] = /^(?:\s*%.*(?:\n|$))*\s*/.exec(paragraph) ?? [];
    const written = paragraph.slice(above.length).trimEnd();
    if (written === "") continue;
    const [, sign = "", inside = written] =
      /^(\$\$|\\\[|\$|\\\()(.*?)(?:\$\$|\\\]|\$|\\\))$/s.exec(written) ?? [];
    const tex = inside.trim();
    const from = index + above.length + sign.length + inside.indexOf(tex);
    try {
      const mathml = temml.renderToString(tex, {
        displayMode: sign !== "$" && sign !== "\\(",
        throwOnError: true,
        xml: true,
        // A copy: Temml writes into it.
        macros: { ...macros },
      });
      if (/^<math[^>]*><\/math>$/.test(mathml)) {
        definitions += `${tex}\n`;
        macros = temml.definePreamble(definitions, { throwOnError: true });
        continue;
      }
      const name = /%\s*(.*?)\s*$/.exec(above.trimEnd())?.[1] ?? "";
      formulas.push({
        name,
        mathml: clean(mathml),
        range: range(from, { start: 0, end: tex.length }),
      });
    } catch (error) {
      const { message, ...place } = fault(tex, error as { message: string; position?: number });
      faults.push({ range: range(from, place), severity: 1, message });
      continue;
    }
    for (const { 0: command, index: start } of tex.matchAll(PLAIN))
      faults.push({
        range: range(from, { start, end: start + command.length }),
        severity: 3,
        message: `The drawing on this page does not show what ${command} adds: a formula has the page's own colour and size, and no lines or boxes.`,
      });
  }
  return { formulas, faults };
}
