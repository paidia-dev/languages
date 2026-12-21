import { expect, test } from "vitest";
import { definitionOf, definitions, mask, wordAt } from "./scan.ts";

const TEXT = `// start: not a label
size = 8
.macro push reg   // a macro
        str \\reg, [sp, #-16]!
.endm
start:  mov x0, #size; loop: sub x0, x0, #1 /* no: label
still = comment */ cbnz x0, loop
text:   .asciz "a: b = c // d"
        b.ne start
        .equ twice, size * 2
  # a comment too: x0
`;

test("a comment, a string and a character are spaces of their length", () => {
  const masked = mask(TEXT);
  expect(masked.length).toBe(TEXT.length);
  expect(masked.split("\n").map((l) => l.length)).toEqual(TEXT.split("\n").map((l) => l.length));
  for (const gone of ["not a label", "still", "a: b", "no: label", "too"])
    expect(masked).not.toContain(gone);
  expect(mask("mov x0, #'\"' // x").trimEnd()).toBe("mov x0, #");
  expect(mask("mov w1, 'a' // x", "comments").trimEnd()).toBe("mov w1, 'a'");
  expect(mask('.ascii "open\nmov').split("\n")[1]).toBe("mov");
});

test("labels, constants and macros, each at its place", () => {
  expect(definitions(TEXT).map((d) => [d.kind, d.name, d.line, d.character])).toEqual([
    ["constant", "size", 1, 0],
    ["macro", "push", 2, 7],
    ["label", "start", 5, 0],
    ["label", "loop", 5, 23],
    ["label", "text", 7, 0],
    ["constant", "twice", 9, 13],
  ]);
  expect(definitionOf(TEXT, "start", 8)?.source).toMatch(/^start: {2}mov x0/);
  // Set twice: the one that holds on the line.
  expect(definitionOf("n = 1\nmov x0, #n\nn = 2\nmov x0, #n", "n", 1)?.line).toBe(0);
  expect(definitionOf("n = 1\nmov x0, #n\nn = 2\nmov x0, #n", "n", 3)?.line).toBe(2);
});

test("the word at a position, and what it is an operand of", () => {
  const at = (line: number, character: number) => wordAt(TEXT, { line, character });
  expect(at(5, 10)).toMatchObject({ text: "mov", first: true });
  expect(at(5, 13)).toMatchObject({ text: "x0", first: false, of: "mov" });
  expect(at(5, 30)).toMatchObject({ text: "sub", first: true });
  expect(at(8, 11)).toMatchObject({ text: "b.ne", first: true });
  expect(at(8, 18)).toMatchObject({ text: "start", first: false, of: "b.ne" });
  expect(at(0, 5)).toBeUndefined();
  expect(at(7, 18)).toBeUndefined();
  expect(wordAt("", { line: 0, character: 0 })).toMatchObject({ text: "", first: true });
  expect(wordAt("1: l", { line: 0, character: 4 })).toMatchObject({ text: "l", first: true });
});
