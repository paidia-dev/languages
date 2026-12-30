/**
 * Checks the steps of a Python program (./steps.py): a statement each, with what it changed and printed, on the lines
 * that the reader typed for the run before; the author's hidden line is none. A program without an end is cut. Run by
 * the `python-steps` check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/python/steps.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { startPackage } from "@paidia/core/conformance";
import { cellsOf, stepText, traceOf } from "../trace.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: steps.check.ts <package-dir>");
const pkg = await startPackage(dir, {
  roles: ["outputs"],
  variant: 0,
  features: { input: ["Ada"] },
});

/** What an output gives of `text`, whose first line the reader does not see. */
async function ask(output: string, text: string) {
  const context = { files: [], firstLine: 1, codeStart: text.indexOf("\n") + 1, afterLength: 0 };
  const uri = pkg.open(text, { uri: "playground:///check/steps.py", context });
  const trigger = output === "run" ? "run" : "demand";
  return pkg.produce({ output, textDocument: { uri }, trigger }, { timeoutMs: 60_000 });
}

const TEXT = `import asyncio; from dataclasses import dataclass; hidden = 1
@dataclass
class Point:
    x: int
    y: int = 0

    def moved(self, by):
        self.x += by
        return self

def fact(n):
    return n * fact(n - 1) if n > 1 else 1

def evens(limit):
    for n in range(0, limit, 2):
        yield n

async def late(n):
    await asyncio.sleep(0)
    return n

from math import *
point = Point(1)
same = point.moved(2)
fact(2)
squares = [
    n * n  # each
    for n in evens(3)
]
both = await asyncio.gather(late(1), late(2))
print(input())
try:
    1 / 0
except ZeroDivisionError:
    many = list(range(100))
ages = {"Ada": {36}}
many[squares]
`;
assert.equal((await ask("run", TEXT)).status, "error");
const { status, items } = await ask("steps", TEXT);
assert.equal(status, "error");
const { steps, more } = traceOf(items);
const said = steps.map(stepText);
const end = said.pop() ?? "";
assert.deepEqual(said, [
  "point = Point(1) | point: Point(x=1, y=0), new",
  "same = point.moved(2) | self: Point(x=1, y=0) (same as point), new | by: 2, new",
  "self.x += by | point: Point(x=3, y=0), was Point(x=1, y=0) | self: Point(x=3, y=0) (same as point), was Point(x=1, y=0)",
  "return self | returns: Point(x=3, y=0) (same as point), new",
  "same = point.moved(2) | same: Point(x=3, y=0) (same as point), new",
  "fact(2) | n: 2, new",
  "return n * fact(n - 1) if n > 1 else 1 | n: 1, new",
  "return n * fact(n - 1) if n > 1 else 1 | returns: 1, new",
  "return n * fact(n - 1) if n > 1 else 1 | returns: 2, new",
  "squares = [ … | limit: 3, new",
  "for n in range(0, limit, 2): | n: 0, new",
  "yield n | yields: 0, new",
  "for n in range(0, limit, 2): | n: 2, was 0",
  "yield n | yields: 2, new",
  "for n in range(0, limit, 2):",
  "squares = [ … | squares: [0, 4], new",
  "both = await asyncio.gather(late(1), late(2))",
  "await asyncio.sleep(0)",
  "await asyncio.sleep(0)",
  "return n | returns: 1, new",
  "return n | returns: 2, new",
  "both = await asyncio.gather(late(1), late(2)) | both: [1, 2], new",
  'print(input()) | Prints "Ada\\n".',
  "1 / 0",
  "except ZeroDivisionError:",
  "many = list(range(100)) | many: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, …] (100 items), new",
  "ages = {\"Ada\": {36}} | ages: {'Ada': {36}}, new",
]);
assert.match(end, /^many\[squares\] \| Traceback [\s\S]*TypeError: list indices/);
assert.equal(more, undefined);
// For the drawing: how many values each holds, and `null` where they have no numbers. Of a long list that is what is
// written: twenty and `…`.
const holding = steps
  .slice(-1)
  .flatMap(cellsOf)
  .filter(({ count }) => count !== undefined);
assert.deepEqual(
  holding.map(({ name, count, first = 0 }) => `${name} ${count} ${first}`),
  ["point 2 null", "same 2 null", "squares 2 0", "both 2 0", "many 21 0", "ages 1 null"],
);

const endless = await ask("steps", "\nn = 0\nwhile True:\n    n += 1\n");
const cut = traceOf(endless.items);
assert.deepEqual([endless.status, cut.steps.length, cut.more], ["ok", 1000, true]);
// The interpreter goes on.
assert.equal((await ask("run", "\nprint(1)\n")).status, "ok");

await pkg.close();
console.log("ok   the steps of a program");
