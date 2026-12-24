import { expect, test } from "vitest";
import { range } from "./places.ts";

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
