/**
 * Checks of the built package that the conformance kit does not make: the number, languages and values that a page
 * names, the places that a text is linked to, the words of each mistake, the layout, and that the library takes
 * every function and option that the editor offers. Run under Node.js, in the world the sandbox frame gives a
 * worker, by the `messageformat-behaviour` check:
 *
 *   node languages/messageformat/behaviour.check.ts <package-dir>
 */
import { isDeepStrictEqual } from "node:util";
import { startPackage } from "@paidia/core/conformance";
import type { Range } from "@paidia/protocol";
import { FUNCTIONS } from "./words.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

let failed = 0;
function expect(name: string, got: unknown, want: unknown) {
  const same = want instanceof RegExp ? want.test(String(got)) : isDeepStrictEqual(got, want);
  if (same) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}: ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
  }
}

const pkg = await startPackage(dir, { variant: 0 });

async function produced(text: string, output: string, argv: string[] = [], number = 1) {
  const textDocument = { uri: pkg.open(text) };
  const { items } = await pkg.produce({
    textDocument,
    output,
    argv,
    args: { number },
    trigger: "run",
  });
  return (kind: string) => items.find((item) => item.kind.includes(kind))?.data;
}
interface Code {
  text: string;
  mappings: { from: Range; to: Range }[];
}
/** The formatted text, and what is said of it. */
async function said(text: string, argv?: string[], number?: number) {
  const items = await produced(text, "message", argv, number);
  const code = (items("code") as Code | undefined)?.text;
  return [...(code === undefined ? [] : [code]), String(items("text/plain")).trimEnd()];
}
const place = ({ start, end }: Range) =>
  `${start.line}:${start.character}-${end.line}:${end.character}`;

const PLURAL = ".input {$n :number}\n.match $n\n0 {{none}}\none {{{$n} file}}\n* {{{$n} files}}\n";
expect("the number of the page", await said(PLURAL, [], 1234), [
  "1,234 files",
  "In English, with n = 1234: the variant *.",
]);
expect("a value that the page names comes first", await said(PLURAL, ["de", "n=0"], 5), [
  "none",
  "In German, with n = 0: the variant 0.",
]);
const code = (await produced(PLURAL, "message"))("code") as Code;
expect(
  "the text is linked to its variant, a placeholder to its own place",
  code.mappings.map(({ from, to }) => `${place(from)} ${place(to)}`),
  ["0:0-0:6 3:0-3:17", "0:0-0:1 3:6-3:10"],
);
expect("a variable without a value", await said("Hi {$name}, {$at :date}"), [
  "Hi {$name}, Mar 14, 2027",
  "In English, with at = 2027-03-14T09:05:00.\n$name has no value here, so its name stands in the text.",
]);
expect("a value that does not fit", await said("{$n :number}", ["n=x"]), /Input is not numeric/);
expect("no language", await said("Hi", ["e!"]), [
  "“e!” names no language. Write it as in en, pt-BR or zh-Hant, and a value as in name=Ada.",
]);
expect("a language without rules", await said("Hi", ["xx"]), [
  "This browser knows no plural forms for the language “xx”.",
]);

const rows = async (text: string, ...argv: string[]) =>
  ((await produced(text, "forms", argv))("table") as { rows: string[][] }).rows.map((row) =>
    row.join(" | "),
  );
expect(
  "the forms of a rank",
  await rows(".input {$n :integer select=ordinal}\n.match $n\none {{{$n}st}}\n* {{{$n}th}}", "en"),
  [
    "English | 0, 4, 5, 6, … | 0th | other | *",
    "English | 1, 21, 101 | 1st | one | one",
    "English | 2, 22, 1.5 | 2th | two | *",
    "English | 3 | 3th | few | *",
  ],
);
expect(
  "a variable that comes of another",
  await rows(
    ".input {$n :integer}\n.local $rest = {$n :offset subtract=1}\n.match $rest\n1 {{one}}\n* {{{$rest}}}",
    "en",
  ),
  [
    "English | 0 | -1 | one | *",
    "English | 1, 3, 4, 5, … | 0 | other | *",
    "English | 2, 1.5 | one | one | 1",
  ],
);
expect(
  "numbers of its own beside the samples",
  (await rows(`${PLURAL}77 {{!}}\n`, "en")).at(-1),
  /77/,
);

const three = [1, 2, 3].map((n) => `.input {$v${n} :number}\n`).join("");
expect(
  "every form of three numbers",
  (await rows(`${three}.match $v1 $v2 $v3\n1 one * {{a}}\n* * * {{b}}\n`, "pl")).length,
  4 * 4 * 4,
);

const diagnosed = async (text: string) =>
  ((await produced(text, "message"))("diagnostics") as { range: Range; message: string }[])
    .map(({ range, message }) => `${place(range)} ${message.slice(0, 30).trimEnd()}`)
    .join("\n");
const N = ".input {$n :number}\n";
for (const [text, want] of [
  ["Hi {$name\n", "0:8-0:9 `}` is missing here."],
  ["a } b", "0:2-0:5 A brace in the text is written"],
  [
    "Hi {{$name}}",
    "0:3-0:10 A placeholder has one brace: `\n0:11-0:12 A brace in the text is written",
  ],
  ["Hi {$n}}😀", "0:7-0:10 A brace in the text is written"],
  ["Hi {|😀", "0:5-0:7 `|` is missing here."],
  [".inptu {$n}", "0:0-0:1 A message that starts with a d\n0:10-0:11 `{{` is missing here."],
  [".match", "0:5-0:6 A name or a value is missing h"],
  ["{$n :number a=1 a=2}", "0:16-0:19 This option is given twice."],
  ["{$n :nubmer}", "0:4-0:11 `:nubmer` is no function of th"],
  [".match $n\n* {{a}}", "0:7-0:9 `.match` has to know how this"],
  [`${N}.match $n\n1 2 {{a}}\n* {{b}}`, "2:0-2:9 A variant has as many keys as"],
  [`${N}.match $n\n1 {{a}}`, "2:0-2:7 A variant with `*` for each ke"],
  [`${N}.match $n\n* {{a}}\n* {{b}}`, "3:0-3:7 A variant above has the same k"],
  [`${N}${N}{{a}}`, "1:0-1:19 This variable is already decla"],
] as const)
  expect(`the words of a mistake in ${JSON.stringify(text)}`, await diagnosed(text), want);

const layout = async (text: string) =>
  pkg.request("textDocument/formatting", {
    textDocument: { uri: pkg.open(text) },
    options: { tabSize: 2, insertSpaces: true },
  }) as Promise<{ newText: string }[]>;
expect(
  "the layout",
  (await layout(".input{$n :number}.match $n   1{{a}} * {{b}}\n"))[0]?.newText,
  ".input {$n :number}\n.match $n\n1 {{a}}\n* {{b}}\n",
);
expect("no layout for a message with a mistake", await layout("{$n"), []);

for (const [name, { kind, options }] of Object.entries(FUNCTIONS)) {
  const needs = name === "currency" ? "currency=EUR" : name === "unit" ? "unit=liter" : "";
  const value = `x=${{ number: "1.5", date: "2027-03-14T09:05:00", text: "a" }[kind]}`;
  const written = Object.entries(options).flatMap(([option, values]) =>
    values.map((v) =>
      needs.startsWith(`${option}=`) ? `${option}=${v}` : `${needs} ${option}=${v}`,
    ),
  );
  const refused = [];
  for (const option of written.length > 0 ? written : [""]) {
    const [, words] = await said(`{$x :${name} ${option}}`, [value]);
    if (words !== `In English, with ${value.replace("=", " = ")}.`) refused.push(option, words);
  }
  expect(`the library takes all that is offered of :${name}`, refused, []);
}

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
process.exit(0);
