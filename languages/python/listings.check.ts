/**
 * Checks the outputs that show a Python program without running it (./listings.py): the parts of the
 * program that instructions and nodes lead to, a line that the page's author hid, and a program that does not
 * compile. Run by the `python-listings` check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/python/listings.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { startPackage } from "@paidia/core/conformance";
import type { Range, Tree } from "@paidia/protocol";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: listings.check.ts <package-dir>");
const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

interface Listing {
  text: string;
  mappings: { from: Range; to: Range }[];
}

let documents = 0;
/** What an output says of `text`, whose first `hidden` lines the reader does not see: its one item. */
async function shown(output: string, text: string, hidden = 0, ends = "ok") {
  const codeStart = text.split("\n").slice(0, hidden).join("\n").length + (hidden && 1);
  const context = { files: [], firstLine: hidden, codeStart, afterLength: 0 };
  const uri = pkg.open(text, { uri: `playground:///listings/${++documents}.py`, context });
  const { status, items } = await pkg.produce(
    { output, textDocument: { uri }, trigger: "change" },
    { timeoutMs: 60_000 },
  );
  assert.deepEqual([status, items.length], [ends, 1]);
  return items[0]?.data as unknown;
}

/** The part of `text` that a range holds; `…` for several lines. */
const partOf = (text: string, { start, end }: Range) =>
  start.line === end.line
    ? text.split("\n")[start.line]?.slice(start.character, end.character)
    : "…";

const TEXT = `print("no run", "\\d")
def f(x):
    return "é😀" + max(x)
`;

const { text, mappings } = (await shown("bytecode", TEXT)) as Listing;
assert.match(text, /^<module>:\n[\s\S]*<code object f>\)\n[\s\S]*\n\nf:\n {2}2 +RESUME/);
const led = mappings.map(
  ({ from, to }) => `${partOf(text, from)?.slice(14)} => ${partOf(TEXT, to)}`,
);
for (const pair of [
  /CALL +2 => print\("no run", "\\d"\)$/,
  /LOAD_GLOBAL .*max.* => max$/,
  /CALL +1 => max\(x\)$/,
])
  assert.ok(
    led.some((one) => pair.test(one)),
    `${pair} is not in\n${led.join("\n")}`,
  );

const nodes: string[] = [];
const visit = ({ label, range, children = [] }: Tree, depth: number) => {
  nodes.push("  ".repeat(depth) + label + (range ? ` => ${partOf(TEXT, range)}` : ""));
  for (const child of children) visit(child, depth + 1);
};
visit((await shown("tree", TEXT)) as Tree, 0);
assert.deepEqual(nodes, [
  "Module",
  '  Expr => print("no run", "\\d")',
  '    Call => print("no run", "\\d")',
  "      func: Name print => print",
  `      args: Constant 'no run' => "no run"`,
  `      args: Constant '\\\\d' => "\\d"`,
  "  FunctionDef f => …",
  "    args: arguments",
  "      args: arg x => x",
  '    body: Return => return "é😀" + max(x)',
  '      BinOp Add => "é😀" + max(x)',
  `        left: Constant 'é😀' => "é😀"`,
  "        right: Call => max(x)",
  "          func: Name max => max",
  "          args: Name x => x",
]);

// Lines are counted from the reader's first, and lead to the text's own.
const hidden = (await shown("bytecode", `a = 1\n${TEXT}`, 1)) as Listing;
assert.match(hidden.text, /\n\nf:\n {2}2 +RESUME/);
assert.equal(hidden.mappings.at(-1)?.to.start.line, 3);

for (const output of ["bytecode", "tree"])
  assert.match(
    JSON.stringify(await shown(output, "x = 1\ny = = 2\n", 0, "error")),
    /"line":1.*SyntaxError: invalid syntax/,
  );

await pkg.close();
console.log("ok   bytecode and syntax tree, with the places that they lead to");
