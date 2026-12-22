import { expect, test } from "vitest";
import { findings, untouched } from "./messages.ts";
import type { Problem } from "./reader.ts";
import { Source } from "./text.ts";

const said = (text: string, problems: Problem[], triple = "") =>
  findings(new Source(text), { problems, triple }).map((f) => [
    f.severity,
    f.line,
    f.message,
    f.fix?.newText,
  ]);

test("a string's length that is miscounted gets the right one", () => {
  const text = '@s = constant [2 x i8] c"abc\\00"';
  const message = "constant expression type mismatch: got type '[4 x i8]' but expected '[2 x i8]'";
  expect(said(text, [{ kind: "syntax", range: [0, 23, 0, 23], message }])).toEqual([
    [
      1,
      0,
      `${message}\nThe text has 4 bytes, each \`\\00\` one of them: its type is \`[4 x i8]\`.`,
      "[4 x i8]",
    ],
  ]);
});

test("a block without its last instruction", () => {
  const problem: Problem = {
    kind: "syntax",
    range: [2, 0, 2, 0],
    message: "expected instruction opcode",
  };
  const [found] = said("define void @f() {\n  %x = add i32 1, 2\n}", [problem]);
  expect(found?.[2]).toContain("The block before this has no end");
});

test("another processor's module is said to be one", () => {
  const text = 'target triple = "x86_64-pc-linux-gnu"';
  expect(said(text, [], "x86_64-pc-linux-gnu")[0]?.slice(0, 2)).toEqual([3, 0]);
  expect(said(text, [], "wasm32-unknown-wasip1")).toEqual([]);
});

test("functions that the passes leave alone, by their own attribute or a group's", () => {
  const text = `define void @a() #0 {
  ret void
}
define void @b() optnone noinline {
  ret void
}
define void @c() #1 {
  ret void
}
attributes #0 = { noinline optnone }
attributes #1 = { nounwind }`;
  expect(untouched(new Source(text))).toMatch(/^@a, @b have the attribute/);
  expect(untouched(new Source("define void @c() {\n  ret void\n}"))).toBeUndefined();
});
