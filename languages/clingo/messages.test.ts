import { expect, test } from "vitest";
import { compareTerms, readAtom } from "./atoms.ts";
import { countLines, readMessages } from "./messages.ts";

test("a message has its place, in characters, and its notes", () => {
  const source = 'a("é") :- not b(X).\nc.';
  const text = `program.lp:1:1-20: error: unsafe variables in:
  a("é"):-[#inc_base];not b(X).
program.lp:1:18-19: note: 'X' is unsafe

-:1:1-2: error: syntax error, unexpected EOF
program.lp:1:3-2:2: info: atom does not occur in any rule head:
  d
`;
  expect(readMessages(text, source)).toEqual([
    {
      severity: "error",
      text: "unsafe variables in:\n  a(\"é\"):-[#inc_base];not b(X).\n'X' is unsafe",
      range: { start: { line: 0, character: 16 }, end: { line: 0, character: 17 } },
    },
    {
      severity: "info",
      text: "atom does not occur in any rule head:\n  d",
      range: { start: { line: 0, character: 2 }, end: { line: 1, character: 1 } },
    },
  ]);
});

test("lines count from the reader's first; a hidden one says so", () => {
  const text =
    "program.lp:5:1-6:2: error: x\nprogram.lp:2:1-3: error: y\nprogram.lp:2:1-5:3: error: z\n";
  expect(countLines(text, 3)).toBe(
    "program.lp:2:1-3:2: error: x\nprogram.lp:hidden line 2:1-3: error: y\nprogram.lp:hidden line 2:1-line 2:3: error: z\n",
  );
  expect(countLines(text, 0)).toBe(text);
});

test("an atom is taken apart at its own commas", () => {
  expect(readAtom('-colour(1,"a, )b",f(2,3),(4,5))')).toEqual({
    signature: "-colour/4",
    args: ["1", '"a, )b"', "f(2,3)", "(4,5)"],
  });
  expect(readAtom("done")).toEqual({ signature: "done/0", args: [] });
  expect(readAtom("3")).toEqual({ signature: "", args: ["3"] });
  expect(readAtom("_'c(3)")).toEqual({ signature: "_'c/1", args: ["3"] });
  expect(["b", "10", "a", "9"].sort(compareTerms)).toEqual(["9", "10", "a", "b"]);
});
