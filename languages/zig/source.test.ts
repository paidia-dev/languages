import { expect, test } from "vitest";
import { Source } from "./source.ts";

test("a place in the whole text is one in the document, with bytes counted as characters", () => {
  const source = new Source("hidden\nconst é = 1;\nb", { firstLine: 1, tests: "test {}" });
  expect(source.text).toBe("hidden\nconst é = 1;\nb\ntest {}");
  expect(source.position(2, 10)).toEqual({ line: 1, character: 8 });
  expect(source.range(2, 7, 2)).toEqual({
    start: { line: 1, character: 6 },
    end: { line: 1, character: 7 },
  });
  expect([1, 2, 3, 4].map((line) => Object.values(source.place(line)))).toEqual([
    ["hidden lines", 1],
    ["main.zig", 1],
    ["main.zig", 2],
    ["tests", 1],
  ]);
  expect(source.position(4, 1)).toBeUndefined();
});

test("a file beside the code is where the code names it", () => {
  const files = [{ name: "a.zig", text: "" }];
  const source = new Source('// "a.zig"\nconst a = @import("a.zig");', { firstLine: 1, files });
  expect(source.naming("a.zig").start).toEqual({ line: 1, character: 18 });
  expect(source.naming("b.zig").start).toEqual({ line: 1, character: 0 });
  expect([source.has("a.zig"), source.has("b.zig")]).toEqual([true, false]);
});

test.each([
  ["pub fn main() void {}", true, false],
  ["pub fn main() void {}\ntest {}", true, true],
  ['test "a // b" {}', false, true],
  ["fn f() void {}\ntest f {}", false, true],
  ["// pub fn main() void {}\nconst s =\n    \\\\test {\n;", false, false],
  ['const s = "test {";\nfn latest() void {}', false, false],
  ["pub const main = other.main;", true, false],
])("what a text has to run: %j", (text, main, tests) => {
  expect(new Source(text).parts).toEqual({ main, tests });
});
