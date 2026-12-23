import { expect, test } from "vitest";
import { producedOf, Source } from "./source.ts";

test("a place in the whole text is one in the document, with bytes counted as characters", () => {
  const source = new Source("hidden\nconst é = 1;\nb", {
    firstLine: 1,
    before: "one\ntwo",
    after: "test {}",
  });
  expect(source.text).toBe("one\ntwo\nhidden\nconst é = 1;\nb\ntest {}");
  expect(source.position(4, 10)).toEqual({ line: 1, character: 8 });
  expect(source.range(4, 7, 2)).toEqual({
    start: { line: 1, character: 6 },
    end: { line: 1, character: 7 },
  });
  expect([1, 3, 4, 5, 6].map((line) => Object.values(source.place(line)))).toEqual([
    ["hidden lines", 1],
    ["hidden lines", 3],
    ["main.zig", 1],
    ["main.zig", 2],
    ["tests", 1],
  ]);
  expect([source.position(2, 1), source.position(6, 1)]).toEqual([undefined, undefined]);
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

test("the hidden parts and the files of a run", () => {
  const source = producedOf({
    document: { text: "code" },
    firstLine: 0,
    context: [
      { name: "t", role: "tests", text: "test {}" },
      { name: "s", role: "setup", text: "const std = 1;" },
    ],
    files: [{ name: "a.txt", role: "file", text: "A" }],
  } as unknown as Parameters<typeof producedOf>[0]);
  expect(source.text).toBe("const std = 1;\ncode\ntest {}");
  expect(source.files).toEqual([{ name: "a.txt", text: "A" }]);
});
