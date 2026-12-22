import { expect, test } from "vitest";
import { countLines, marks, PROGRAM, type Report } from "./messages.ts";

/** What Nix prints of an addition on line 2 that fails. */
const ERROR = [
  "\x1b[31;1merror:\x1b[0m",
  "       … while evaluating a path segment",
  `         \x1b[34;1mat \x1b[35;1m${PROGRAM}:2:10\x1b[0m:`,
  "            1| let",
  "            2|   f = x: x + 1;",
  "             |          \x1b[31;1m^\x1b[0m",
  "            3| in",
  "",
  "       \x1b[31;1merror:\x1b[0m cannot coerce \x1b[35;1ma set\x1b[0m to a string: { }",
  "",
].join("\n");

test("lines count from the reader's first", () => {
  expect(countLines(ERROR, 0)).toBe(ERROR);
  expect(countLines(ERROR, 1).split("\n").slice(2, 7)).toEqual([
    `         \x1b[34;1mat \x1b[35;1m${PROGRAM}:1:10\x1b[0m:`,
    "            1|   f = x: x + 1;",
    "             |          \x1b[31;1m^\x1b[0m",
    "            2| in",
    "",
  ]);
});

test("a place in a hidden line says so, and the line is not shown", () => {
  expect(countLines(ERROR, 2).split("\n").slice(2, 5)).toEqual([
    `         \x1b[34;1mat \x1b[35;1m${PROGRAM}:hidden line 2:10\x1b[0m:`,
    "            1| in",
    "",
  ]);
});

test("the lines of a value or a trace are left as they are", () => {
  const trace = "trace: 3| not a place\n  7| nor this\n";
  expect(countLines(trace, 2)).toBe(trace);
  const other = ERROR.replaceAll(PROGRAM, "/libraries/nixpkgs/lib/lists.nix");
  expect(countLines(other, 2)).toBe(other);
});

test("an error is marked at its innermost place in the document, as the editor counts", () => {
  const reports: Report[] = [
    {
      type: "error",
      message: "wrong",
      at: [
        { path: "/libraries/nixpkgs/lib/lists.nix", line: 1, column: 1 },
        // Two bytes for `é'.
        { path: PROGRAM, line: 2, column: 8 },
        { path: PROGRAM, line: 1, column: 1 },
      ],
    },
    { type: "warning", message: "old", at: [{ path: PROGRAM, line: 1, column: 1 }] },
    {
      type: "error",
      message: "of a file beside it",
      at: [{ path: "/page/own.nix", line: 1, column: 1 }],
    },
    { type: "json", text: "1" },
  ];
  const range = (line: number, start: number, end: number) => ({
    start: { line, character: start },
    end: { line, character: end },
  });
  expect(marks(reports, 'let x = 1;\n"é" + foo-bar')).toEqual([
    {
      kind: "application/vnd.playground.diagnostics+json",
      data: [
        { range: range(1, 6, 13), severity: 1, source: "nix", message: "wrong" },
        { range: range(0, 0, 3), severity: 2, source: "nix", message: "old" },
      ],
    },
  ]);
  expect(marks([], "")).toEqual([]);
});
