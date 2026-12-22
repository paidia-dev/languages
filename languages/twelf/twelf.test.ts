import { expect, test } from "vitest";
import { code, diagnostic, places, reason, solvedNames, sorter } from "./messages.ts";
import { constant, meaning, nameAt } from "./outline.ts";

test("messages sorted: a query to its line, a %solve to its last constant", () => {
  const text =
    "%solve two : even N.\n%define n = N.\n%solve % between\n t:a.\n%{ %solve no : a. }%";
  expect([...solvedNames(text)]).toEqual(["two", "n", "t"]);
  const part = sorter(solvedNames(text));
  const sorted = (messages: string[]) => messages.map((m) => [part(m), m.trim()]);
  expect(
    sorted([
      "nat : type.\n",
      "%query 1 *\n",
      "\neven N.\n",
      "N = z.\n",
      "____\n",
      "%solve \neven N.\n",
      " OK\n",
      "two : even z = ez.\n",
      "n : nat = z.\n",
      "three : nat.\n",
      "%mode +{N:nat} (even N).\n",
      "string : type.\n",
      "string:1.1-1.4 Error: \nwrong\n",
    ]).map(([of]) => of),
  ).toEqual([
    "signature",
    ...Array(4).fill("answers"),
    ...Array(4).fill("answers"),
    "signature",
    "theorems",
    "signature",
    "error",
  ]);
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
    "string:2.8-2.10 Error: \nno ν, see string:1.1-1.3 and string:3.6-3.8\n",
    1,
  );
  expect(error).toEqual({
    range: { start: { line: 1, character: 5 }, end: { line: 1, character: 6 } },
    severity: 1,
    source: "twelf",
    message: "no ν, see in the hidden lines before the code and line 2, column 6",
  });
  expect(diagnostic(document, "string:1.1-1.2 Error: \n 2 errors found\n")).toEqual([]);
  expect(places(document).offset(7)).toEqual({ line: 1, character: 0 });
});

test("what Twelf refuses is marked, and an error without a place is the first line's", () => {
  const [refused] = diagnostic(
    "% %trustme\na : type.\n %trustme b : a.",
    "string:%trustme not safe: Toggle `unsafe' flag\n",
  );
  expect(refused?.range).toEqual({
    start: { line: 2, character: 1 },
    end: { line: 2, character: 9 },
  });
  expect(refused?.message).toBe(
    "Twelf takes %trustme only with its flag `unsafe`, which is off here.",
  );
  expect(diagnostic("a\nb", "string:Something\n", 1)[0]).toMatchObject({
    message: "Something",
    range: { start: { line: 1, character: 0 } },
  });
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
  const [first, second] = [
    constant(text, `${byte("ν.\nb")} 0\x1fa\x1fa : ν.\n`),
    constant(text, `${byte("ν -> ν")} 0\x1fa\x1fa : ν -> ν.\n`),
  ];
  expect(first).toEqual({ name: "a", declaration: "a : ν.", start: { line: 1, character: 0 } });
  expect(second?.start).toEqual({ line: 4, character: 0 });
  expect(constant(text, "-1 -1\x1fx\x1fx : ν.")).toEqual({ name: "x", declaration: "x : ν." });
  const known = [first, second].filter((c) => c !== undefined);
  expect(meaning(known, "a", { line: 3, character: 8 })).toBe(first);
  expect(meaning(known, "a", { line: 5, character: 4 })).toBe(second);
  expect(nameAt("x : list.nil A.", 7)).toEqual({ name: "list.nil", start: 4, end: 12 });
  expect(nameAt("x : a.", 3)).toBeUndefined();
});
