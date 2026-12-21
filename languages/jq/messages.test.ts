import { expect, test } from "vitest";
import { asArgument, countLines, readMessages } from "./messages.ts";

test("each message with its place, marks and columns counted in bytes", () => {
  const filter = '"é" | foo\n| bar';
  const text = `jq: error: foo/0 is not defined at <top-level>, line 1, column 8:
    "é" | foo
           ^^^
jq: error: syntax error, unexpected end of file, expecting ';' or ')' at <top-level>, line 2, column 3:
    | bar
      ^^^
jq: 2 compile errors`;
  expect(readMessages(text, filter)).toEqual([
    {
      message: "foo/0 is not defined",
      range: { start: { line: 0, character: 6 }, end: { line: 0, character: 9 } },
    },
    {
      message: "syntax error, unexpected end of file, expecting ';' or ')'",
      range: { start: { line: 1, character: 2 }, end: { line: 1, character: 5 } },
    },
  ]);
});

test("a message on a line that ends as Windows ends it", () => {
  const text = `jq: error: foo/0 is not defined at <top-level>, line 2, column 3:
    | foo\r
      ^^^
jq: 1 compile error`;
  expect(readMessages(text, "1\r\n| foo\r\n")).toEqual([
    {
      message: "foo/0 is not defined",
      range: { start: { line: 1, character: 2 }, end: { line: 1, character: 5 } },
    },
  ]);
});

test("a filter that starts with a minus sign is one column further left than jq says", () => {
  expect(asArgument("-1 | f")).toEqual({ argument: " -1 | f", shift: 1 });
  const text = `jq: error: f/0 is not defined at <top-level>, line 1, column 7:
     -1 | f
          ^
jq: 1 compile error`;
  expect(readMessages(text, "-1 | f")[0]?.range).toEqual({
    start: { line: 0, character: 5 },
    end: { line: 0, character: 6 },
  });
});

test("a message without a place is the first line's", () => {
  expect(
    readMessages("jq: error: module not found: a\n\njq: 1 compile error\n", 'import "a" as a;'),
  ).toEqual([
    {
      message: "module not found: a",
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 16 } },
    },
  ]);
  expect(readMessages("", ".")).toEqual([]);
});

test("line numbers count from the reader's code, and hidden lines are named", () => {
  const text = (at: string) =>
    `jq: error: foo/0 is not defined at ${at}, column 3:\n    | foo\n      ^^^\n`;
  const all = text("<top-level>, line 2") + text("<top-level>, line 3");
  expect(countLines(all, 2)).toBe(text("<setup>, line 2") + text("<top-level>, line 1"));
  expect(countLines(all, 0)).toBe(all);
});
