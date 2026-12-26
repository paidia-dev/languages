import { expect, test } from "vitest";
import { diagnostics, parseReports, problems } from "./messages.ts";

const span = (d: { range: { start: object; end: object } }) => [d.range.start, d.range.end];

test("reports are lines, with their messages' line ends and Rscript's list of calls", () => {
  expect(
    parseReports(
      "warning 2 0 NAs introduced\\nby coercion\nerror 12 5 Error in f(2) : a\\\\b\\nCalls: f -> g\\n\n",
    ),
  ).toEqual([
    { kind: "warning", line: 2, column: 0, message: "NAs introduced\nby coercion" },
    { kind: "error", line: 12, column: 5, message: "Error in f(2) : a\\b" },
  ]);
});

test("a report is at its line of the document, from where its statement begins", () => {
  const text = "x <- 1\nif (x)   stop('no')  \n";
  const [found] = diagnostics(
    [{ kind: "error", line: 2, column: 10, message: "Error: no" }],
    text,
    { first: 1, last: 3 },
  );
  expect(found && span(found)).toEqual([
    { line: 1, character: 9 },
    { line: 1, character: 19 },
  ]);
});

test("one in the page's hidden code says so, at the nearest line that is seen; a loop's is one", () => {
  const report = { kind: "warning" as const, line: 1, column: 1, message: "old" };
  const found = diagnostics([report, report, { ...report, line: 9 }], "a\nb\nc", {
    first: 2,
    last: 3,
  });
  expect(found.map((d) => [d.range.start.line, d.message])).toEqual([
    [1, "In the page's hidden code: old"],
    [2, "In the page's hidden code: old"],
  ]);
});

test.each([
  ["<text>:3:3: unexpected symbol\n2: y <- maen(x)\n3: a b\n     ^", "x\ny\na bcd", 2, 2, 3],
  ["<text>:1:7: unexpected symbol\n1: a other\n          ^", "a other", 0, 2, 7],
  ["<text>:1:6: unexpected symbol\n1: '😀' zz\n         ^", "'😀' zz", 0, 5, 7],
  ["<text>:1:15: unexpected symbol\n1: \tab(1) zz\n                  ^", "\tab(1) zz + 1", 0, 7, 8],
  ["<text>:1:8: unexpected input\n1: x <- 5 \u2028\n           ^", "x <- 5 \u2028", 0, 7, 8],
  ["<text>:3:0: unexpected end of input\n1: f(1,\n2: \n  ^", "f(1,\n", 0, 3, 4],
  ["'\\q' is an unrecognized escape in character string (<text>:1:9)", "x <- 'a\\q'", 0, 7, 9],
])("R's own words of a syntax error, at its place: %j", (error, text, line, start, end) => {
  const [found] = problems({ error }, text);
  expect(found && span(found)).toEqual([
    { line, character: start },
    { line, character: end },
  ]);
  expect(found?.message).not.toMatch(/<text>|\n/);
});

test("R moves a tab on to the next multiple of 8", () => {
  const unknown = [
    { name: "maen", line: 1, column: 9, end: 12 },
    { name: "f", line: 2, column: 17, end: 17 },
  ];
  const found = problems({ unknown }, "\tmaen(2)\n1234567;\tf()\n");
  expect(found.map(span)).toEqual([
    [
      { line: 0, character: 1 },
      { line: 0, character: 5 },
    ],
    [
      { line: 1, character: 9 },
      { line: 1, character: 10 },
    ],
  ]);
});

test("a function that is nowhere is a warning at its name", () => {
  const unknown = [{ name: "maen", line: 2, column: 6, end: 9 }];
  expect(problems({ unknown }, "x <- 1\n'é😀';maen(x)\n")).toEqual([
    {
      range: { start: { line: 1, character: 6 }, end: { line: 1, character: 10 } },
      severity: 2,
      source: "R",
      message: 'could not find function "maen"',
    },
  ]);
});
