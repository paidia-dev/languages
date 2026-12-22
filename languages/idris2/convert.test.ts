import { expect, test } from "vitest";
import {
  compileProblem,
  expressionProblem,
  goalsOf,
  quotePlaces,
  shiftLines,
  tagOf,
} from "./convert.ts";

test("places in the module's own text count the reader's lines", () => {
  const crash = "ERROR: Unhandled input for My.App.f at My.App:12:1--13:8";
  expect(shiftLines(crash, "My.App", 0)).toBe(crash);
  expect(shiftLines(crash, "My.App", 10)).toBe(
    "ERROR: Unhandled input for My.App.f at My.App:2:1--3:8",
  );
  expect(shiftLines(crash, "My.App", 12)).toBe(
    "ERROR: Unhandled input for My.App.f at the setup, line 12",
  );
  // Another module's place is left as it is.
  const other = "at Prelude.Num:91:3--93:44 and Not.My.App:12:1--12:2";
  expect(shiftLines(other, "My.App", 10)).toBe(other);
});

test("the editor's messages quote the code at a place", () => {
  const text = "module Main\n\nx = f 😀 1\n\nShow T where\n  show = f\n";
  expect(
    quotePlaces(
      "Unsolved holes:\nMain.{n:827} introduced at: \nMain:3:5--3:8\n 1 | module Main\n 3 | x = f 😀 1\n         ^^^\n",
      "Main",
      text,
    ),
  ).toBe("Unsolved holes:\nMain.{n:827} introduced at: \n`f 😀`");
  expect(quotePlaces("Main.Show at Main:5:1--6:11 is already defined.", "Main", text)).toBe(
    "Main.Show at `Show T where …` is already defined.",
  );
});

test("an excerpt shows the reader's line numbers, and none for the setup", () => {
  const message = "Main:10:1--10:4\n  8 | a\n  9 | b\n 10 | c = 1\n      ^^^";
  expect(shiftLines(message, "Main", 8)).toBe(
    "Main:2:1--2:4\n    | a\n  1 | b\n  2 | c = 1\n      ^^^",
  );
});

test("a wrong expression is marked in the document", () => {
  const text = "module Main\nx = 😀 + yy\n";
  const range = { start: { line: 1, character: 4 }, end: { line: 1, character: 11 } };
  const message = "Undefined name yy. \n\n(Interactive):1:12--1:14\n 1 | :t      😀 + yy\n";
  expect(expressionProblem(text, message, range, 3)).toMatchObject({
    range: { start: { line: 1, character: 9 }, end: { line: 1, character: 11 } },
    message: "Undefined name yy.",
  });
  expect(expressionProblem(text, "No.", range, 3)).toMatchObject({ range, message: "No." });
});

test("why there is no program is marked at its place, or at main, without our own command", () => {
  const text = '%foreign "x"\nbeep : PrimIO ()\n\nmain : IO ()\nmain = primIO beep\n';
  const main = { start: { line: 3, character: 0 }, end: { line: 3, character: 12 } };
  const why = "Error: No backend takes it.\n\nMain:1:1--2:17\n 1 | :exec Main.main\n     ^^^^^^\n";
  expect(compileProblem(text, "Main", why, main)).toMatchObject({
    range: { start: { line: 0, character: 0 }, end: { line: 1, character: 16 } },
    message: "No backend takes it.",
  });
  const type = "Error: Mismatch.\n\n(Interactive):1:7--1:16\n 1 | :exec Main.main\n";
  expect(compileProblem(text, "Main", type, main)).toMatchObject({
    range: main,
    message: "Mismatch.",
  });
  // A place within a sentence stays.
  const inside = "Error: Main:1:1--2:17 is odd.";
  expect(compileProblem(text, "Main", inside, main)).toMatchObject({
    range: main,
    message: "Main:1:1--2:17 is odd.",
  });
});

test("a hole is a goal, each name in it a tag that says where the hole is", () => {
  const range = { start: { line: 3, character: 7 }, end: { line: 3, character: 11 } };
  const { item, left } = goalsOf(
    [
      {
        name: "rhs",
        fullName: "Main.rhs",
        type: "Vect n a",
        range,
        premises: [
          { name: "a", type: "Type", uses: "0" },
          { name: "x", type: "a", uses: "any" },
        ],
      },
    ],
    () => "?rhs at line 4",
  );
  expect(left).toBe(0);
  expect(item.data).toEqual({
    goals: [
      {
        name: "?rhs at line 4",
        hypotheses: [
          { names: ["0 a"], type: { text: "Type", tags: [{ id: "0@3:7:Type", from: 0, to: 4 }] } },
          { names: ["x"], type: { text: "a", tags: [{ id: "1@3:7:a", from: 0, to: 1 }] } },
        ],
        conclusion: {
          text: "Vect n a",
          tags: [
            { id: "2@3:7:Vect", from: 0, to: 4 },
            { id: "3@3:7:n", from: 5, to: 6 },
            { id: "4@3:7:a", from: 7, to: 8 },
          ],
        },
      },
    ],
  });
  expect(tagOf("12@3:7:a:b")).toEqual({ name: "a:b", at: { line: 3, character: 7 } });
  expect(tagOf("x")).toBeUndefined();
});
