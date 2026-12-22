import { expect, test } from "vitest";
import {
  lspPosition,
  moduleName,
  namesIn,
  slice,
  touches,
  utf16Range,
  withoutComments,
} from "./text.ts";

const range = (line: number, from: number, to: number) => ({
  start: { line, character: from },
  end: { line, character: to },
});

test("columns count characters in the compiler and UTF-16 units in the editor", () => {
  const text = 'a = 1\ns = "é😀"; x';
  expect(utf16Range(text, range(1, 4, 9))).toEqual(range(1, 4, 10));
  expect(lspPosition(text, { line: 1, character: 11 })).toEqual({ line: 1, character: 10 });
  // Past the end of a line, and past the last line.
  expect(utf16Range(text, range(0, 3, 9))).toEqual(range(0, 3, 9));
  expect(utf16Range(text, range(5, 0, 2))).toEqual(range(5, 0, 2));
});

test("a module's name is its header's, outside comments", () => {
  expect(moduleName("main : IO ()")).toBe("Main");
  expect(moduleName("{- {- module A -}\nmodule B -}\n-- module C\nmodule Data.Üb'x\n")).toBe(
    "Data.Üb'x",
  );
  expect(moduleName("||| Of the module.\nmodule A\n")).toBe("A");
  expect(moduleName('s = """\nmodule A\n"""')).toBe("Main");
  expect(moduleName("{-- A header --}\nmodule A\n")).toBe("A");
  expect(moduleName("{--------\n-- A header\n--------}\nmodule A\n")).toBe("A");
});

test("comments become spaces, and strings stay", () => {
  expect(withoutComments('x = "--" -- y\nz {- a\n b -} = \'"\' -- c')).toBe(
    `x = "--"     \nz     \n      = '"'     `,
  );
  expect(withoutComments('s = """\n-- a\n"""')).toBe('s = """\n-- a\n"""');
  // What closes a block: dashes before a brace, but not in a line comment within it.
  expect(withoutComments("{----} a {-} b {--- c -} d")).toBe("       a     b           d");
  expect(withoutComments("{- a\n-- b -}\n--} c")).toBe("    \n       \n    c");
});

test("names: identifiers with their module, and operators", () => {
  const names = (text: string) => namesIn(text).map(({ name }) => name);
  expect(names("(x : Data.Vect.Vect (plus n 0x1F) a') -> x :: xs ++ _")).toEqual([
    "x",
    "Data.Vect.Vect",
    "plus",
    "n",
    "a'",
    "x",
    "::",
    "xs",
    "++",
  ]);
  expect(names("let y = \"z\" in 'q' -- w")).toEqual(["y"]);
  expect(namesIn("  Vect n")).toEqual([
    { name: "Vect", from: 2, to: 6 },
    { name: "n", from: 7, to: 8 },
  ]);
});

test("ranges", () => {
  expect(touches(range(1, 2, 4), range(1, 4, 9))).toBe(true);
  expect(touches(range(1, 2, 4), range(1, 5, 9))).toBe(false);
  const text = "abc\ndef\nghi";
  expect(slice(text, { start: { line: 0, character: 1 }, end: { line: 2, character: 2 } })).toBe(
    "bc\ndef\ngh",
  );
  expect(slice(text, range(1, 1, 2))).toBe("e");
});
