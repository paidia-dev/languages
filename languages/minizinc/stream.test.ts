import { describe, expect, test } from "vitest";
import { countLines, type Message, rangeOf, Text, Unbounded } from "./stream.ts";

const printed = (argv: string[], messages: Message[], firstLine = 0) => {
  const text = new Text(argv, firstLine);
  return messages.map((message) => text.of(message).text).join("");
};

const SOLUTION: Message = { type: "solution", output: { dzn: "x = 1;\n" }, time: 120 };
const STATUS: Message = { type: "status", status: "OPTIMAL_SOLUTION", time: 250 };

test("variables without bounds are found in a flat model that comes in pieces", () => {
  const flat =
    "var 1..9: a;\nvar int: x:: output_var;\nvar int: y;\nvar bool: b;\nconstraint int_le(1,x);\n";
  const unbounded = new Unbounded();
  expect(flat.split(/(?<=in)/).flatMap((piece) => unbounded.read(piece))).toEqual(["x", "y"]);
});

describe("the text of the command", () => {
  test("a solution, its separator and the status", () => {
    expect(printed([], [SOLUTION, STATUS])).toBe("x = 1;\n----------\n==========\n");
    // This package asks for it, after a command that solves nothing (-e).
    expect(printed([], [{ type: "time", time: 120 }])).toBe("");
  });

  test("the separator has a line of its own, whatever the model prints", () => {
    const solution: Message = { type: "solution", output: { raw: "one" } };
    expect(printed([], [solution])).toBe("one\n----------\n");
    expect(printed([], [{ type: "solution", output: { raw: "" } }])).toBe("----------\n");
  });

  test("a warning names each place on the way once", () => {
    const frame = (firstColumn: number, description: string, isCompIter = false) => ({
      location: { filename: "/model.mzn", firstLine: 2, firstColumn, lastLine: 2, lastColumn: 9 },
      description,
      isCompIter,
    });
    const stack = [frame(1, "call 'forall'"), frame(3, "i = 1", true)];
    expect(printed([], [{ type: "warning", message: "odd", stack }])).toBe(
      "Warning: odd\n/model.mzn:2.1-9\n  in call 'forall'\n    with i = 1\n\n",
    );
  });

  test("a trace is a text, an expression with its place, or data of any shape", () => {
    const trace = (section: string, message: unknown): Message => ({
      type: "trace",
      section,
      message,
    });
    const location = { filename: "/model.mzn", firstLine: 3, firstColumn: 12, lastLine: 3 };
    const expression = { message: "x > 1", location: { ...location, lastColumn: 27 } };
    expect(
      printed([], [trace("default", "one\n"), trace("trace_exp", expression), trace("own", [1])]),
    ).toBe("one\n/model.mzn:3.12-27:\n  x > 1\n[1]\n");
  });

  test("the reader's options shape it", () => {
    expect(printed(["--output-time"], [SOLUTION, STATUS])).toBe(
      "x = 1;\n% time elapsed: 0.12 s\n----------\n==========\n% time elapsed: 0.25 s\n",
    );
    expect(
      printed(
        ["--soln-sep", "", "--soln-comma", ",", "--search-complete-msg", "done"],
        [SOLUTION, SOLUTION, STATUS],
      ),
    ).toBe("x = 1;\n,\nx = 1;\ndone\n");
  });

  test("--output-mode says which of the sections it is", () => {
    const output = { raw: "hi", dzn: "x = 1;\n" };
    expect(printed([], [{ type: "solution", output }])).toBe("hi\n----------\n");
    expect(printed(["--output-mode", "dzn"], [{ type: "solution", output }])).toBe(
      "x = 1;\n----------\n",
    );
    const json = '{  "x" : 9007199254740993,  "s" : "a, {"}';
    const solution: Message = { type: "solution", output: { raw: "hi", json } };
    expect(printed(["--output-mode", "json"], [solution])).toBe(
      '{\n  "x" : 9007199254740993,\n  "s" : "a, {"\n}\n----------\n',
    );
    expect(printed(["--json-stream"], [solution])).toBe(
      `{"type":"solution","output":{"json":${json},"raw":"hi"}}\n`,
    );
  });

  test("the lines of the JSON stream count from the reader's first", () => {
    const location = { filename: "/model.mzn", firstLine: 5, lastLine: 6 };
    const warning = { type: "warning", message: "odd", location } as Message;
    expect(printed(["--json-stream"], [warning], 2)).toContain('"firstLine":3,"lastLine":4');
  });

  test("statistics are printed when the reader asks", () => {
    const messages: Message[] = [
      { type: "statistics", statistics: { flatTime: 0.1, method: "minimize" } },
      { type: "statistics", statistics: { failures: 3 } },
    ];
    expect(printed([], messages)).toBe("");
    expect(printed(["-s"], messages)).toBe(
      '% Generated FlatZinc statistics:\n%%%mzn-stat: flatTime=0.1\n%%%mzn-stat: method="minimize"\n%%%mzn-stat-end\n%%%mzn-stat: failures=3\n%%%mzn-stat-end\n',
    );
    expect(printed(["--solver-statistics"], messages)).toBe(
      "%%%mzn-stat: failures=3\n%%%mzn-stat-end\n",
    );
  });
});

describe("places", () => {
  const location = (firstLine: number, firstColumn: number, lastColumn: number) => ({
    filename: "/model.mzn",
    firstLine,
    firstColumn,
    lastLine: firstLine,
    lastColumn,
  });

  test("a place in the document, whose columns count code points", () => {
    const message = "";
    expect(rangeOf({ message, location: location(2, 6, 7) }, "% a\né😀 = xy;\n")).toEqual({
      start: { line: 1, character: 6 },
      end: { line: 1, character: 8 },
    });
    const library = { ...location(2, 1, 1), filename: "std/redefs.mzn" };
    expect(rangeOf({ message, location: library }, "a\nb")).toBeUndefined();
    const stack = [{ location: location(1, 1, 1), description: "call 'p'", isCompIter: false }];
    expect(rangeOf({ message, location: library, stack }, "a\nb")).toEqual({
      start: { line: 0, character: 0 },
      end: { line: 0, character: 1 },
    });
  });

  test("lines count from the reader's first; a hidden one is named", () => {
    expect(countLines("/model.mzn:5.3-9\n", 2)).toBe("model.mzn:3.3-9\n");
    expect(countLines("model.mzn:5.3-7.9: x", 2)).toBe("model.mzn:3.3-5.9: x");
    expect(countLines("model.mzn:2.3-9", 2)).toBe("model.mzn:hidden line 2.3-9");
    expect(countLines("model.mzn:2.3-5.9", 2)).toBe("model.mzn:hidden line 2.3-line 3.9");
    expect(countLines("model.mzn:2.3-9", 0)).toBe("model.mzn:2.3-9");
  });
});
