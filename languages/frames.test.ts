import { STATE_KIND } from "@paidia/protocol";
import { expect, test } from "vitest";
import { Frames } from "./frames.ts";
import { stepText, traceOf } from "./trace.ts";

/** A program whose first line is hidden. */
const LINES = ["setup()", "list = [1]", "add(list)", "", "def add(to)", "to << 2", "end"];

/** The steps of a program that comes to these places. */
function steps(...moments: string[][]) {
  const frames = new Frames((line) => {
    const title = LINES[line - 1];
    return line > 1 && title ? { title, isQuiet: /^(def\b|end$)/.test(title) } : undefined;
  });
  for (const moment of moments) frames.tell(moment.join("\n"));
  return traceOf(frames.items([], [STATE_KIND])).steps;
}

test("a step has what its statement changed, in each call by itself", () => {
  const all = steps(
    ["1\t0\t0", "\t0\tProgram"],
    ["2\t0\t0", "\t0\tProgram"],
    ["3\t0\t0", "\t0\tProgram", "list\t[1]\t\t7"],
    ["6\t0\t0", "\t0\tProgram", "list\t[1]\t\t7", "\t1\tadd", "to\t[1]\t\t7", "n\t…\t9 digits\t"],
    ["7\t0\t0", "\t0\tProgram", "list\t[1, 2]\t\t7", "\t1\tadd", "to\t[1, 2]\t\t7"],
    // It goes on with a line that has begun, for which nothing is left to do.
    ["3\t1\t0", "\t0\tProgram", "list\t[1, 2]\t\t7"],
    ["0\t0\t0", "\t0\tProgram", "list\t[1, 2]\t\t7"],
  );
  expect(all.map(stepText)).toEqual([
    "list = [1] | list: [1], new",
    "add(list) | to: [1] (same as list), new | n: … (9 digits), new",
    "to << 2 | list: [1, 2], was [1] | to: [1, 2] (same as list), was [1]",
  ]);
});

test("the state has the program, the calls that are left out, and the others", () => {
  const program = [
    "\t0\tProgram",
    "list\t[]\t\t7\t0",
    "from1\t{5}\t\t8\t1\t1",
    "set\t{5}\t\t9\t1\t-",
  ];
  const all = steps(["2\t0\t0"], ["0\t0\t3", ...program, "\t8\tadd", "list\t[]\t\t7"]);
  expect(all[0]?.items[0]?.data).toEqual({
    groups: [
      {
        title: "Program",
        cells: [
          { name: "list", value: "[]", count: 0, was: null },
          { name: "from1", value: "{5}", count: 1, first: 1, was: null },
          { name: "set", value: "{5}", count: 1, first: null, was: null },
        ],
      },
      { title: "… 3 more", cells: [] },
      {
        title: "add",
        cells: [{ name: "list", value: "[]", note: "same as list of Program", was: null }],
      },
    ],
  });
});
