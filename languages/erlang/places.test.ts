import { expect, test } from "vitest";
import { range, setupFiles } from "./places.ts";

const text = '-module(a).\nmain() ->\n    io:format("é𝄞", [Nmae]).\n';

test("the compiler's places cover the word there, counted in characters", () => {
  expect(range(text, 3, 22)).toEqual({
    start: { line: 2, character: 22 },
    end: { line: 2, character: 26 },
  });
  expect(range(text, 3, 7)).toEqual({
    start: { line: 2, character: 6 },
    end: { line: 2, character: 7 },
  });
});

test("a line alone is the line's text, no place the start", () => {
  expect(range(text, 3, 0)).toMatchObject({ start: { character: 4 }, end: { character: 29 } });
  expect(range(text, 0, 0)).toEqual({
    start: { line: 0, character: 0 },
    end: { line: 0, character: 0 },
  });
});

test("a page's modules are compiled under their own names", () => {
  expect(
    setupFiles([
      { uri: "a", role: "prelude", text: "-module(shapes).\n" },
      { uri: "b", role: "setup", text: "f() -> 1.\n" },
      { uri: "c", role: "other", text: "" },
    ] as never),
  ).toEqual([
    { text: "-module(shapes).\n", file: "shapes.erl" },
    { text: "f() -> 1.\n", file: "setup2.erl" },
  ]);
});
