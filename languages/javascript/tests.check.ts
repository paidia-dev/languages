/**
 * Checks what the page's tests say of a JavaScript or a TypeScript program (./check.ts). Run by the
 * `javascript-tests` and the `typescript-tests` check:
 *
 *   node languages/javascript/tests.check.ts <package-dir> <.js|.ts>
 */
import { stripTypeScriptTypes } from "node:module";
import { type Case, checkTests } from "../tests.check.ts";

const [, , dir, extension = ".js"] = process.argv;

const typescript = extension === ".ts";

/** Of TypeScript; without the types, in the same places, of JavaScript. */
const cases: Case[] = [
  {
    name: "tests in Node.js's form pass, in the file's order, whatever the program prints",
    code: `console.log("FAIL sums: forged");
export const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
// Not exported, and no import of the program's.
const twice = (x: number) => 2 * x;
const test = "the program's own";
await 0;
`,
    tests: `import { describe, it, test } from "node:test";
import assert, { deepEqual } from "node:assert/strict";

test("sums", () => {
  assert.equal(total([1, 2, 3]), 6);
});
describe("twice", () => {
  it("doubles", () => deepEqual([twice(2)], [4]));
  it.skip("is not asked for", () => assert.fail());
});
test("waits", async () => {
  await new Promise((done) => setTimeout(done, 20));
  await assert.rejects(async () => none(), ReferenceError);
});
test("the program does not see the tests' names", () => {
  assert.equal(typeof globalThis.assert, "undefined");
});
`,
    gives: `ok
ok sums
ok twice › doubles
SKIP twice › is not asked for
ok waits
ok the program does not see the tests' names`,
  },
  {
    name: "a failure says what was expected and what came, and the tests after it run",
    setup: "const hidden = 1;\n",
    code: `console.log("ok sums");

const total = (xs: any) => {
  if (xs.length === 0) xs.none.length;
  return xs[0] + xs[1];
};
const later = () => new Promise((_, no) => setTimeout(() => no(new Error("late")), 5));
`,
    tests: `import test from "node:test";
import assert from "assert";
test("sums", () => assert.equal(total([1, 2, 3]), 6, "all of them"));
test("lists", () => assert.deepEqual([hidden, "1"], [1, 2]));
test("nothing", () => {
  total([]);
});
test("rejects", () => later());
test("throws", () => assert.throws(() => total([1, 2]), /x/));
test("unhandled", () => {
  Promise.reject(new RangeError("nobody waits"));
});
test("last", () => assert.strictEqual(total([2, 2]), 4));
`,
    gives: `ok
FAIL sums: all of them: expected 6, got 3
FAIL lists: expected [ 1, 2 ], got [ 1, '1' ]
FAIL nothing: TypeError: Cannot read properties of undefined (reading 'length')
FAIL rejects: Error: late
FAIL throws: expected an exception, got none
FAIL unhandled: RangeError: nobody waits
ok last
at 4:32 TypeError: Cannot read properties of undefined (reading 'length')
at 7:64 Error: late`,
  },
  {
    name: "a test that never ends is stopped at the limit; those before it are told",
    code: 'const total = () => {\n  for (;;) console.log("ok loops");\n};\n',
    tests: `import test from "node:test";
test("first", () => {});
test("loops", () => total());
`,
    gives: "timeout\nok first",
    timeoutMs: 3000,
  },
  {
    name: "tests that do not compile are not the reader's mistake",
    code: "const x = 1;\n",
    tests: 'import test from "node:test";\ntest("x", () => {\n  const = 1;\n});\n',
    gives: `error\nFAIL tests${extension}: line 3: Variable declaration expected.`,
  },
  {
    name: "tests that fail outside a test name the line",
    code: "const f = () => {\n  throw new Error('no');\n};\n",
    tests: 'import test from "node:test";\n\ntest("first", () => {});\nf();\n',
    gives: `error
ok first
FAIL tests${extension}: line 4: Error: no
at 2:9 Error: no`,
  },
  {
    name: "a program that fails before its tests gives no verdict",
    code: "const x: any = 1;\n\nx();\n",
    tests: 'import test from "node:test";\ntest("x", () => {});\n',
    gives: "error\nat 3:1 TypeError: x is not a function",
  },
  {
    name: "an error deep in hidden code marks the reader's line that led to it",
    setup:
      "const deep = (n: number): void => {\n  if (n === 0) throw new Error('deep');\n  deep(n - 1);\n};\n",
    code: "const n = 50;\ndeep(n);\n",
    tests: 'import test from "node:test";\ntest("x", () => {});\n',
    gives: "error\nat 2:1 Error: deep",
  },
];

if (typescript)
  cases.push({
    name: "a type error fails the program, not its tests, which run all the same",
    setup: "const factor: number = 2;\n",
    code: `const twice = (x: number): number => factor * x;

const text: string = twice(2);
`,
    tests: `import test from "node:test";
import assert from "node:assert/strict";
test("doubles", () => assert.equal(twice("4"), 8));
`,
    gives: `ok
FAIL main.ts: main.ts:3:7: Type 'number' is not assignable to type 'string'.
ok doubles
at 3:7 Type 'number' is not assignable to type 'string'.`,
  });

const source = (code: string) =>
  typescript ? code : stripTypeScriptTypes(code, { mode: "strip" });
await checkTests(
  dir,
  extension,
  cases.map((c) => ({ ...c, code: source(c.code), setup: source(c.setup ?? "") })),
);
