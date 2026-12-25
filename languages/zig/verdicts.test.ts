import { expect, test } from "vitest";
import { report, testName } from "./verdicts.ts";

const OUTPUT = `1/5 main.test.adds...OK
2/5 main.test.prints...a line
OK
3/5 main.decltest.f...expected 3, found 4
FAIL (TestExpectedEqual)
main.zig:9:5: in main.decltest.f
    try expectEqual(3, 4);
    ^
4/5 main.test_0...SKIP
5/5 shapes.test.leaks...OK
[SafeAllocator] (err): leaked [addr: 830010, len: 4 (0x4) align: 1] allocated at: 
(empty stack trace)

3 passed; 1 skipped; 1 failed.
1 errors were logged.
1 tests leaked memory.
`;

test("each test has its verdict, and a message if it failed", () => {
  const { verdicts, printed, total, left } = report(OUTPUT, true);
  expect(verdicts).toEqual([
    { name: "adds", ok: true },
    { name: "prints", ok: true },
    {
      name: "f",
      ok: false,
      message:
        "expected 3, found 4\nerror.TestExpectedEqual\nmain.zig:9:5: in main.decltest.f\n    try expectEqual(3, 4);\n    ^",
    },
    { name: "test_0", ok: false, message: "skipped" },
    {
      name: "shapes: leaks",
      ok: false,
      message: "[SafeAllocator] (err): leaked [addr: 830010, len: 4 (0x4) align: 1]",
    },
  ]);
  expect([printed, total, left]).toEqual(["a line\n", 5, 0]);
});

test("a test that ends the program, and those after it", () => {
  const output = "1/3 main.test.a...OK\n2/3 main.test.b...panic: integer overflow\n";
  const { verdicts, left } = report(output, true);
  expect(verdicts[1]).toEqual({ name: "b", ok: false, message: "panic: integer overflow" });
  expect(left).toBe(1);
  expect(report(output, false).verdicts[1]?.message).toBe("still running");
});

test("what a test prints is not taken for a verdict", () => {
  const { verdicts } = report("1/1 main.test.a...OK\nFAIL (Mine)\nOK\nAll 1 tests passed.\n", true);
  expect(verdicts).toEqual([{ name: "a", ok: true }]);
});

test("names", () => {
  expect(testName("main.test.a.b")).toBe("a.b");
  expect(testName("main.test_0")).toBe("test_0");
  expect(testName("lib.shapes.test.area")).toBe("lib.shapes: area");
});
