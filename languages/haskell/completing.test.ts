import { expect, test } from "vitest";
import { atCursor, header, without, wordAt } from "./completing.ts";

test.each([
  ["x = Data.Map.ins", { start: 4, qualifier: "Data.Map" }],
  ["x = M.", { start: 4, qualifier: "M" }],
  ["x = put", { start: 4, qualifier: "" }],
  ["x = ", { start: 4, qualifier: "" }],
  ["x = f .", { start: 7, qualifier: undefined }],
  ["x = [1..le", { start: 8, qualifier: "" }],
])("the word at the end of %j", (line, word) => {
  expect(wordAt(`a\n${line}`, 1, line.length)).toEqual({ line: 1, ...word });
});

test("an expression stands in for the word at the cursor, whole", () => {
  expect(atCursor("x = f M.inse y", { line: 0, start: 6, qualifier: "M" })).toBe("x = f () y");
});

const PROGRAM = [
  "module Main where",
  "import Data.List",
  "f :: Int -> Int",
  "f 0 = 1",
  "f n = case n of",
  "main :: IO ()",
  "main = print (f 1)",
];

test("without the declaration before the line where GHC stops, and what belongs to it", () => {
  // `case … of` with nothing after it: GHC's error is at the next line.
  expect(without(PROGRAM.join("\n"), [5])).toBe(
    [...PROGRAM.slice(0, 2), "", "", "", ...PROGRAM.slice(5)].join("\n"),
  );
  expect(without("", [0])).toBeUndefined();
});

test("without an operator's or a pattern's declaration, the others of that form stay", () => {
  const operators = [
    "(<+>) a b = a",
    "(<->) a b = (",
    "x = 1",
    "(<+>) :: a",
    "(y, z) = 1",
    "(v, w) = (",
  ];
  expect(without(operators.join("\n"), [2])).toBe(operators.with(1, "").join("\n"));
  expect(without([...operators, "end = 1"].join("\n"), [6])).toBe(
    [...operators.with(5, ""), "end = 1"].join("\n"),
  );
});

test("the header and the imports alone", () => {
  expect(header(PROGRAM.join("\n"))).toBe([...PROGRAM.slice(0, 2), "", "", "", "", ""].join("\n"));
});
