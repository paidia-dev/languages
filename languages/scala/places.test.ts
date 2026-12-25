import { expect, it } from "vitest";
import { frames, lineIn } from "./places.ts";

const URL = "blob:null/1-2";

it("reads the places of the module's frames in either browser's form", () => {
  expect(
    frames(`Error: x\n    at f (${URL}:3:9)\n    at ${URL}:1:2\n    at g (other.js:7:7)`, URL),
  ).toEqual([
    [2, 8],
    [0, 1],
  ]);
  expect(frames(`f@${URL}:3:9\n@${URL}:1:2`, URL)).toEqual([
    [2, 8],
    [0, 1],
  ]);
});

it("gives the line of the innermost place that is in the file", () => {
  // Line 1: column 0 is line 4 of the library, column 8 is line 2 of the program. Line 3: column 4,
  // line 21 of the program.
  const map = JSON.stringify({
    sources: ["https://x/List.scala", "file:///Main.scala"],
    mappings: "AAIA,QCFA;;IAmBA",
  });
  const line = (...places: [number, number][]) => lineIn("Main.scala", places, map);
  expect(line([0, 3], [0, 9])).toBe(2);
  expect(line([2, 5], [0, 9])).toBe(21);
  expect(line([0, 3], [1, 0], [7, 7])).toBe(undefined);
});
