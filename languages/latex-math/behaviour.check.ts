/**
 * Checks of the built package that the conformance kit does not make: the words of each error with its place,
 * what of Temml's MathML a page draws, each language and style, signs without Braille, definitions,
 * completion, and the verdicts of a page's tests. Run under Node.js, in the world the sandbox frame gives a
 * worker, by the `latex-math-behaviour` check:
 *
 *   node languages/latex-math/behaviour.check.ts <package-dir>
 */
import { isDeepStrictEqual } from "node:util";
import { itemsToText, startPackage } from "@paidia/core/conformance";
import type { Diagnostic } from "@paidia/protocol";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

let failed = 0;
function expect(name: string, got: unknown, want: unknown) {
  const same = want instanceof RegExp ? want.test(String(got)) : isDeepStrictEqual(got, want);
  if (same) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}: ${JSON.stringify(got)}, wanted ${want}`);
  }
}

const pkg = await startPackage(dir, { variant: 0 });

async function produce(output: string, text: string, more: object = {}) {
  const textDocument = { uri: pkg.open(text) };
  const { items, status } = await pkg.produce({ output, trigger: "run", textDocument, ...more });
  return { items, status, said: itemsToText(items) };
}
const spoken = async (text: string, options?: object) =>
  (await produce("spoken", text, options ? { options } : {})).said.trimEnd();

/** The words of each error, and where it is. */
const ERRORS: [string, RegExp, string][] = [
  ["\\frac{1}{2", /^This \{ has no \}/, "{"],
  ["\\sqrt[3{x}", /^This \[ has no \]/, "["],
  ["\\frac{1}", /^Something is missing at the end/, "}"],
  ["\\left( x", /^This \\left has no \\right/, "\\left"],
  ["x \\right)", /^This \\right has no \\left/, "\\right"],
  ["\\begin{pmatrix} a & b", /^This \\begin has no \\end/, "\\begin{pmatrix}"],
  ["a \\end{pmatrix}", /^This \\end has no \\begin/, "\\end"],
  ["\\begin{matrix}a\\end{pmatrix}", /^\\begin\{matrix\} is closed by \\end\{pmatrix\}/, "\\end"],
  ["\\begin{nothing}a\\end{nothing}", /^There is no environment nothing here/, "{nothing}"],
  ["a}", /^This \} has no \{/, "}"],
  ["a & b", /^& separates the columns/, "&"],
  ["x^2^3", /^Two exponents/, "^"],
  ["x_2_3", /^Two indices/, "_"],
  ["x^", /^Something is missing after \^/, "^"],
  ["\\alhpa + 1", /^There is no command \\alhpa here/, "\\alhpa"],
  ["a $ b", /^No \$ is needed/, "$"],
  ["\\newcommand{\\pi}{3}", /^There is a \\pi already/, "\\newcommand"],
  [
    "\\newcommand{\\a}{\\a} \\a",
    /^A command here is defined by itself/,
    "\\newcommand{\\a}{\\a} \\a",
  ],
  ["\\hline", /^Temml: \\hline valid only within array environment$/, "\\hline"],
  ["x\n\n% a name\n$$ \\alhpa $$", /^There is no command/, "\\alhpa"],
  ["\\text{😀} \\frac{😀", /^This \{ has no \}/, "{"],
  ["x^😀 + \\alhpa", /^There is no command/, "\\alhpa"],
];
for (const [text, words, at] of ERRORS) {
  const all: Diagnostic[] = await pkg.diagnostics(pkg.open(text));
  const [fault] = all;
  expect(`${JSON.stringify(text)}: one error`, all.length, 1);
  if (!fault) continue;
  const line = text.split("\n")[fault.range.start.line] ?? "";
  expect(fault.message, fault.message, words);
  expect("its place", line.slice(fault.range.start.character, fault.range.end.character), at);
}

/** What the page draws: nothing in it is refused, and what it leaves out is said. */
const all = await produce(
  "formula",
  "\\cancel{x} + \\boxed{y} + \\color{red}{z}\n\n\\begin{align}a &= b\\end{align}\n\n\\ce{2H2 + O2 -> 2H2O}",
);
const drawings = all.items.map((i) => (i.data as { mathml: string }).mathml).join("");
expect("only elements that a page draws", /<\/?(?:menclose|span|a)\b/.test(drawings), false);
expect(
  "equations stand below their signs",
  /columnalign="right"[^>]*><mi>a<.*columnalign="left"[^>]*><mrow><mo>=</.test(drawings),
  true,
);
expect("each formula has words", all.said, /^crossed out x plus y plus z\n1 lines, .*\n2 normal H/);
expect("a note where the drawing has less", (await pkg.diagnostics(pkg.open("\\boxed{x}")))[0], {
  severity: 3,
  range: { start: { line: 0, character: 0 }, end: { line: 0, character: 6 } },
  message:
    "The drawing on this page does not show what \\boxed adds: a formula has the page's own colour and size, and no lines or boxes.",
});

expect("no formula", (await produce("formula", "% a name\n")).said, "There is no formula yet.\n");
expect(
  "a wide space is no word",
  await spoken("x = 1, \\quad y = 2"),
  "x equals 1, comma, y equals 2",
);
expect("a hat", await spoken("\\hat{x}"), "x hat");
expect("not in", await spoken("x \\not\\in A"), "x is not a member of A");
expect(
  "a definition holds below, and one inside a formula there alone",
  await spoken(
    "\\newcommand{\\f}{a}\n\n\\newcommand{\\g}{\\f} \\g\n\n\\renewcommand{\\f}{b}\n\n\\f",
  ),
  "a\nb",
);

/** Each language and each style reads a fraction in a way of its own. */
const LANGUAGES = "af ca da de en es fr hi it ko nb nn sv".split(" ");
const readings = await Promise.all(
  LANGUAGES.map((language) =>
    spoken("\\sqrt{\\frac{x+1}{2}} \\ge 0", { language, style: "clearspeak" }),
  ),
);
expect(
  "each language has words",
  readings.every((said) => said.length > 20),
  true,
);
expect("no two languages are the same", new Set(readings).size, LANGUAGES.length);
const STYLES = ["clearspeak", "mathspeak", "brief", "superbrief"];
const styles = await Promise.all(
  STYLES.map((style) => spoken("\\frac{x+1}{2}", { language: "page", style })),
);
const [german] = (await produce("spoken", "x", { options: { language: "de" } })).items;
expect("the page hears which language it is", german?.lang, "de");
const settings = { spoken: { options: { language: "de" } } };
const context = { firstLine: 0, codeStart: 0, afterLength: 0, files: [], settings };
const half = pkg.open("\\frac{a}{b}", { context });
expect(
  "the editor speaks the chosen language too",
  JSON.stringify(
    await pkg.request("textDocument/hover", {
      ...{ textDocument: { uri: half }, position: { line: 0, character: 2 } },
    }),
  ),
  /a geteilt durch b/,
);
expect("each style", styles, [
  "the fraction with numerator x plus 1, and denominator 2",
  "StartFraction x plus 1 Over 2 EndFraction",
  "StartFrac x plus 1 Over 2 EndFrac",
  "Frac x plus 1 Over 2 EndFrac",
]);

expect(
  "Braille, or the signs that have none",
  (await produce("braille", "\\alpha^2\n\n\\neg p \\land \\prod_i a_i")).said,
  "⠨⠁⠘⠆\nNo Braille: Speech Rule Engine has none for ¬ ∏\n",
);

/** The text after choosing a completion at its end, places of a snippet as `$1`. */
async function completed(text: string, label: string, character = text.length) {
  const uri = pkg.open(text);
  const position = { line: 0, character };
  const answer = (await pkg.request("textDocument/completion", {
    textDocument: { uri },
    position,
  })) as { label: string; detail?: string; textEdit: { newText: string } }[];
  const found = answer.find((one) => one.label === label);
  return found && `${found.textEdit.newText}${found.detail ? ` ${found.detail}` : ""}`;
}
expect("a command with its arguments", await completed("\\fra", "\\frac"), "\\\\frac{$1}{$2}");
expect("a symbol with its sign", await completed("\\al", "\\alpha"), "\\\\alpha α");
expect("a command before its brace", await completed("\\fra{a}", "\\frac", 4), "\\\\frac");
expect("an environment", await completed("\\begin{pm", "pmatrix"), "pmatrix}");
expect("no command after a line break", await completed("a \\\\", "\\alpha"), undefined);

/** The verdicts of a page's tests on a text. */
const verdicts = async (text: string, tests: string) => {
  const { said, status } = await produce("check", text, { tests });
  return `${status}\n${said}`;
};
const HALF = "% One half of x\n\\frac{x}{2}";
expect("another spelling", await verdicts("{x \\over 2}", HALF), "ok\nok One half of x\n");
expect(
  "spaces do not count",
  await verdicts("a\\,b\\ \\text{if}\\ c", "ab\\text{ if }c"),
  "ok\nok Formula 1\n",
);
expect(
  "another formula, both in words",
  await verdicts("\\frac{2}{x}", HALF),
  /FAIL One half of x.*StartFraction x Over 2 EndFraction.*StartFraction 2 Over x EndFraction/s,
);
expect(
  "other brackets, which are read the same",
  await verdicts("\\begin{bmatrix}a\\\\b\\end{bmatrix}", "\\begin{pmatrix}a\\\\b\\end{pmatrix}"),
  /FAIL Formula 1: It is read as it should be, and written with other signs/,
);
expect("no formula to check", await verdicts("", HALF), /FAIL One half of x: There is no formula/);
expect(
  "a mistake in the text",
  await verdicts("\\frac{x}{2}\n\n\\frac{", HALF),
  /^error\nok One.*\n3:6 error: This \{/s,
);
expect("a mistake in the tests", await verdicts("x", "\\frac{"), /FAIL The page's test: This \{/);

await pkg.close();
process.exit(failed === 0 ? 0 : 1);
