/**
 * Checks of the built package that the conformance kit does not make: places after an emoji, the kinds of
 * a finding, the fixes, the corrected text with its links, and the dialects. Run under Node.js, in the
 * world the sandbox frame gives a worker, by the `english-behaviour` check:
 *
 *   node languages/english/behaviour.check.ts <package-dir>
 */
import { isDeepStrictEqual } from "node:util";
import { startPackage } from "@paidia/core/conformance";
import type { Range } from "@paidia/protocol";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

let failed = 0;
function expect(name: string, got: unknown, want: unknown) {
  if (isDeepStrictEqual(got, want)) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}: ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
  }
}

const pkg = await startPackage(dir, { variant: 0 });

const at = (text: string, { start, end }: Range) => {
  const lines = text.split("\n");
  return start.line === end.line
    ? lines[start.line]?.slice(start.character, end.character)
    : undefined;
};
async function told(text: string): Promise<string[]> {
  const found = await pkg.diagnostics(pkg.open(text));
  return found.map(({ range, severity }) => `${severity} ${at(text, range)}`);
}

expect("a place after an emoji", await told("The cat 😀 sat on teh mat.\n"), ["2 teh"]);
expect("a matter of style is no warning", await told("I am more happier now.\n"), [
  "3 more happier",
]);
expect("what stands in code is no prose", await told("Use `teh` here.\n"), []);

const text = "We must adress this.\nThe the end.\n";
const uri = pkg.open(text);
const actions = (await pkg.request("textDocument/codeAction", {
  textDocument: { uri },
  range: { start: { line: 0, character: 9 }, end: { line: 0, character: 9 } },
  context: { diagnostics: [] },
})) as { title: string; edit: { changes: Record<string, { newText: string }[]> } }[];
expect(
  "the fixes at a word, the best first, then all in the text",
  [actions.at(0), actions.at(-1)].map((action) => [
    action?.title,
    action?.edit.changes[uri]?.map(({ newText }) => newText),
  ]),
  [
    ["Write “address”", ["address"]],
    ["Take the first suggestion everywhere", ["address", "The"]],
  ],
);

const produce = async (output: string, uri: string, options: Record<string, string> = {}) =>
  (await pkg.produce({ output, textDocument: { uri }, trigger: "run", options })).items[0]
    ?.data as {
    text: string;
    rows: string[][];
    mappings: { from: Range; to: Range }[];
  };
const result = await produce("corrected", uri);
expect("the corrected text", result.text, "We must address this.\nThe end.\n");
expect(
  "each change is linked to what it was",
  result.mappings.map(({ from, to }) => `${at(text, to)} > ${at(result.text, from)}`),
  ["adress > address", "The the > The"],
);

const inDialect = async (dialect: string) => {
  const options = { dialect };
  const settings = { corrections: { options } };
  const context = { firstLine: 0, codeStart: 0, afterLength: 0, files: [], settings };
  const colour = pkg.open("The colour is grey, not gray.\n", { context });
  const marks = (await pkg.diagnostics(colour)).length;
  const { rows } = await produce("corrections", colour, options);
  return [rows.map(([word]) => word), marks, (await produce("corrected", colour)).text];
};
expect("the editor and the outputs in American English", await inDialect("american"), [
  ...[["“colour”", "“grey”"], 2, "The color is gray, not gray.\n"],
]);
expect("in British English", await inDialect("british"), [
  ...[["“gray”"], 1, "The colour is grey, not grey.\n"],
]);

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
process.exit(0);
