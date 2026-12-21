import { expect, it } from "vitest";
import { places, rangeOf } from "./places.ts";

const REPORT = [
  "Error: 𝕨+𝕩: Expected equal shape prefix",
  "at 1+𝕩",
  "    ^",
  "main.bqn:2:",
  "  F←{𝕨+𝕩}",
  "      ^",
  "main.bqn:3:",
  "  \tab F 2",
  "  \t   ^",
  "",
].join("\n");

it("places reads every place in the file, the innermost first", () => {
  expect(places(REPORT, "main.bqn")).toEqual([
    { line: 1, from: 4, to: 5 },
    { line: 2, from: 4, to: 5 },
  ]);
});

it("rangeOf counts UTF-16 units, lines after the hidden ones, and is never empty", () => {
  const text = "F←{𝕨+𝕩}\nab";
  expect(rangeOf({ line: 1, from: 4, to: 6 }, text, 1)).toEqual({
    start: { line: 0, character: 5 },
    end: { line: 0, character: 8 },
  });
  expect(rangeOf({ line: 1, from: 2, to: 2 }, text)).toEqual({
    start: { line: 1, character: 1 },
    end: { line: 1, character: 2 },
  });
  expect(rangeOf({ line: 0, from: 0, to: 1 }, text, 1)).toBeUndefined();
});
