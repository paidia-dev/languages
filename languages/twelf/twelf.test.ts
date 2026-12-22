import { expect, test, vi } from "vitest";
import {
  code,
  declared,
  diagnostic,
  places,
  read,
  reason,
  solvedNames,
  sorter,
  stopped,
} from "./messages.ts";
import { meaning, nameAt, outline } from "./outline.ts";

/** A message as Twelf writes it, when it has read as far as `line`; an error may have a mark. */
const heard = (text: string, line = 1, mark = "") =>
  read(`${line}.1-${line}.1\x03${mark}${text}`, false);

test("the names that searches define", () => {
  const text =
    "%solve two : even N.\n%define n = N.\n%solve % between\n t:a.\n%{ %solve no : a. }%";
  expect([...solvedNames(text)]).toEqual(["two", "n", "t"]);
});

test("messages sorted: a query to its line, a %solve to its last constant", () => {
  const part = sorter();
  // One that begins with `>` is loose.
  const sorted = (messages: string[]) =>
    messages.map((m) => part(m.startsWith(">") ? { ...heard(m.slice(1)), loose: true } : heard(m)));
  expect(
    sorted([
      "nat : type.\n",
      "%query 1 *\n",
      "\neven N.\n",
      "N = z.\n",
      "____\n",
      "%solve \neven N.\n",
      " OK\n",
      ">two : even z = ez.\n",
      ">_ : nat = z.\n",
      "three : nat.\n",
      ">%fquery even z.\n",
      ">Constraints:\n",
      "%mode +{N:nat} (even N).\n",
      "string : type.\n",
      "string:1.1-1.4 Error: \nwrong\n",
    ]),
  ).toEqual([
    "signature",
    ...Array(4).fill("answers"),
    ...Array(4).fill("answers"),
    "signature",
    "answers",
    "signature",
    "theorems",
    "signature",
    "error",
  ]);
  // The other searches and theorems, and an error that says nothing of being one.
  expect(["%querytabled 1 1", "%define n = N"].map((m) => sorter()(heard(m)))).toEqual([
    "answers",
    "answers",
  ]);
  expect(
    sorted(["unique", "covers", "reduces", "terminates", "total"].map((word) => `%${word} a.\n`)),
  ).toEqual(Array(5).fill("theorems"));
  expect(part(heard("Family a has no worlds declaration\n", 1, "\x01"))).toBe("error");
});

test("comments blanked in place, nested ones and the end of the text too", () => {
  expect(code('a : b. % c\n%{ x %{ y }%\n z }% d : "% e".\n%query 1 1 a.\n%.\nf : g.')).toBe(
    `a : b. ${" ".repeat(3)}\n${" ".repeat(12)}\n${" ".repeat(5)} d : "% e".\n%query 1 1 a.\n  \n${" ".repeat(6)}`,
  );
});

test("an error's place, from bytes, and the places its text names", () => {
  const document = "hidden\n𝔸 : ν.\nβ : δ.";
  const [error] = diagnostic(
    document,
    heard("string:2.8-2.10 Error: \nno ν, see string:1.1-1.3 and string:3.6-3.8\n"),
    1,
  );
  expect(error).toEqual({
    range: { start: { line: 1, character: 5 }, end: { line: 1, character: 6 } },
    severity: 1,
    source: "twelf",
    message: "no ν, see in the hidden lines before the code and line 2, column 6",
  });
  expect(diagnostic(document, heard("string:1.1-1.2 Error: \n 2 errors found\n"))).toEqual([]);
  expect(places(document).offset(7)).toEqual({ line: 1, character: 0 });
});

test("an error without a place is the declaration's that Twelf had read", () => {
  const text =
    "a : type. % b.\n\n%total\n  X (list.nil X).\nb : a. c : a.\n%trustme %total X (a X).\n";
  const places = (line: number) => {
    const range = declared(text, line);
    return range && [range.start.line, range.start.character, range.end.line, range.end.character];
  };
  expect(places(1)).toEqual([0, 0, 0, 9]);
  expect(places(4)).toEqual([2, 0, 3, 17]);
  // Two that end on one line, and a line on which none ends.
  expect(places(5)).toEqual([4, 0, 4, 13]);
  expect(places(2)).toEqual([2, 0, 3, 17]);
  expect(places(7)).toBeUndefined();

  const message = (written: string, line: number) =>
    diagnostic(text, heard(written, line, "\x01"), 1)[0];
  expect(message("Family a has no worlds declaration\n", 4)).toMatchObject({
    message: "Family a has no worlds declaration",
    range: declared(text, 4),
  });
  expect(message("string:%trustme not safe: Toggle `unsafe' flag\n", 6)).toMatchObject({
    message: "Twelf takes %trustme only with its flag `unsafe`, which is off here.",
    range: { start: { line: 5, character: 0 } },
  });
  const first = { start: { line: 1, character: 0 }, end: { line: 1, character: 0 } };
  expect(message("Something\n", 9)?.range).toEqual(first);
  expect(stopped(text, "why", 6, 1)).toMatchObject({
    message: "Twelf stopped: why.",
    range: declared(text, 6),
  });
  expect(stopped(text, "why", undefined, 1).range).toEqual(first);
});

test("why Twelf stopped", () => {
  expect(reason(new Error("exit with exit code 2"), "Out of memory.  Unable to allocate")).toBe(
    "it needs more memory than it may use",
  );
  expect(reason(new Error("exit with exit code 1"), "unhandled exception: Match\n")).toBe(
    "unhandled exception: Match",
  );
});

test("the outline: where a constant is named, and which of two a use means", () => {
  const text = "ν : type.\na :\n  ν.\nb : ν = a.\na : ν -> ν.\nc : a.\n";
  const byte = (needle: string) =>
    new TextEncoder().encode(text.slice(0, text.indexOf(needle))).length;
  const constant = outline(text);
  const [first, second] = [
    constant(`${byte("ν.\nb")} 0\x1fa\x1fa : ν.\n`),
    constant(`${byte("ν -> ν")} 0\x1fa\x1fa : ν -> ν.\n`),
  ];
  expect(first).toEqual({ name: "a", declaration: "a : ν.", start: { line: 1, character: 0 } });
  expect(second?.start).toEqual({ line: 4, character: 0 });
  expect(constant("-1 -1\x1fx\x1fx : ν.")).toEqual({ name: "x", declaration: "x : ν." });
  const known = [first, second].filter((c) => c !== undefined);
  expect(meaning(known, "a", { line: 3, character: 8 })).toBe(first);
  expect(meaning(known, "a", { line: 5, character: 4 })).toBe(second);
  expect(nameAt("x : list.nil A.", 7)).toEqual({ name: "list.nil", start: 4, end: 12 });
  expect(nameAt("x : a.", 3)).toBeUndefined();
});

test("the outline of a long text reads the text once, not for each constant", () => {
  /** How many characters are split for a text of so many constants. */
  const work = (constants: number) => {
    const line = "abc : nat.\n";
    const entries = Array.from(
      { length: constants },
      (_, i) => `${i * line.length + 6} 0\x1fabc\x1f${line}`,
    );
    const split = vi.spyOn(String.prototype, "split");
    const found = entries.map(outline(line.repeat(constants)));
    const characters = split.mock.contexts.reduce((n: number, text) => n + String(text).length, 0);
    split.mockRestore();
    expect(found.map((c) => c?.start?.line)).toEqual([...entries.keys()]);
    return characters;
  };
  expect(work(400)).toBeLessThan(5 * work(100));
});
