import { expect, test } from "vitest";
import { definitionOf, definitions, isAtt, mask, wordAt } from "./scan.ts";

const NASM = `; start: not a label
size    equ 8
%macro  push2 2         ; a macro
        push %1
%endmacro
start:  mov rax, size
.loop:  dec rax
        jnz .loop       ; to line 6
other   db "a: b ; c", 10
.loop:  times 2 dw 5
%define twice size * 2
`;
const GNU = `# start: not a label
size = 8
.macro push2 a          # a macro
        push \\a
.endm
start:  movq $size, %rax; loop: decq %rax /* no: label
still */ jnz loop
text:   .asciz "a: b # c"
        .equ twice, size * 2
`;

test("a comment, a string and a character are spaces of their length", () => {
  for (const [text, syntax, gone] of [
    [NASM, "nasm", ["not a label", "a: b", "; c", "to line"]],
    [GNU, "gnu", ["not a label", "a: b", "# c", "no: label", "still"]],
  ] as const) {
    const masked = mask(text, syntax);
    expect(masked.split("\n").map((l) => l.length)).toEqual(text.split("\n").map((l) => l.length));
    for (const part of gone) expect(masked).not.toContain(part);
  }
  expect(mask("mov al, ';' ; x", "nasm", "comments").trimEnd()).toBe("mov al, ';'");
});

test("labels, constants and macros, each at its place", () => {
  const found = (text: string, syntax: "nasm" | "gnu") =>
    definitions(text, syntax).map((d) => [d.kind, d.name, d.line, d.character]);
  expect(found(NASM, "nasm")).toEqual([
    ["constant", "size", 1, 0],
    ["macro", "push2", 2, 8],
    ["label", "start", 5, 0],
    ["label", "start.loop", 6, 0],
    ["label", ".loop", 6, 0],
    ["label", "other", 8, 0],
    ["label", "other.loop", 9, 0],
    ["label", ".loop", 9, 0],
    ["constant", "twice", 10, 8],
  ]);
  expect(found(GNU, "gnu")).toEqual([
    ["constant", "size", 1, 0],
    ["macro", "push2", 2, 7],
    ["label", "start", 5, 0],
    ["label", "loop", 5, 26],
    ["label", "text", 7, 0],
    ["constant", "twice", 8, 13],
  ]);
});

test("a local label is that of the last label before it", () => {
  expect(definitionOf(NASM, "nasm", ".loop", 7)?.line).toBe(6);
  expect(definitionOf(NASM, "nasm", ".loop", 9)?.line).toBe(9);
  expect(definitionOf(NASM, "nasm", "start.loop", 9)?.line).toBe(6);
});

test("the word at a position, and whether an instruction is wanted there", () => {
  const word = (text: string, syntax: "nasm" | "gnu") =>
    wordAt(text, syntax, { line: 0, character: text.length });
  expect(word("a: rep mov", "nasm")).toMatchObject({ text: "mov", first: true });
  expect(word("mov rax, [ra", "nasm")).toMatchObject({ text: "ra", first: false, of: "mov" });
  expect(word("1: nop; movq %ra", "gnu")).toMatchObject({ text: "%ra", first: false, of: "movq" });
  expect(word("nop; mo", "gnu")).toMatchObject({ text: "mo", first: true });
  expect(word("nop ; mo", "nasm")).toBeUndefined();
});

test("whose order the operands have", () => {
  const text = "nop\n.intel_syntax noprefix\nnop\n# .att_syntax\n.att_syntax\nnop";
  expect([0, 2, 4, 5].map((line) => isAtt(text, "gnu", line))).toEqual([true, false, false, true]);
  expect(isAtt(text, "nasm", 0)).toBe(false);
});
