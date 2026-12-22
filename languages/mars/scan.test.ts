import { expect, test } from "vitest";
import { definitionOf, definitions, entry, has, mask, statementOn, wordAt } from "./scan.ts";

const TEXT = `# start: not a label
.eqv SIZE, 8
.macro push (%reg)   # a macro
        sw %reg, 0(sp)
.end_macro
start:  li t0, SIZE # no: label
text:   .asciz "a: b # c"
        beq t0, t1, start
$L1:    li a0, ':'
`;

test("a comment, a string and a character are spaces of their length", () => {
  const masked = mask(TEXT);
  expect(masked.split("\n").map((l) => l.length)).toEqual(TEXT.split("\n").map((l) => l.length));
  for (const gone of ["not a label", "a macro", "a: b", "no: label", "':'"])
    expect(masked).not.toContain(gone);
  expect(mask("li a0, '\"' # x").trimEnd()).toBe("li a0,");
  expect(mask("li a0, '#' # x", "comments").trimEnd()).toBe("li a0, '#'");
  expect(mask('.ascii "open\nli').split("\n")[1]).toBe("li");
  expect(mask('.ascii "a\\"b" # c', "comments").trimEnd()).toBe('.ascii "a\\"b"');
});

test("labels, names of `.eqv` and macros, each at its place", () => {
  expect(definitions(TEXT).map((d) => [d.kind, d.name, d.line, d.character])).toEqual([
    ["constant", "SIZE", 1, 5],
    ["macro", "push", 2, 7],
    ["label", "start", 5, 0],
    ["label", "text", 6, 0],
    ["label", "$L1", 8, 0],
  ]);
  expect(definitionOf(TEXT, "start")?.source).toBe("start:  li t0, SIZE");
  expect(definitionOf(TEXT, "nowhere")).toBeUndefined();
});

test("the word at a position, and the statement before it", () => {
  const at = (line: number, character: number) => wordAt(TEXT, { line, character });
  expect(at(5, 9)).toMatchObject({ text: "li", first: true });
  expect(at(5, 12)).toMatchObject({ text: "t0", first: false, before: "li" });
  expect(at(5, 17)).toMatchObject({ text: "SIZE", first: false, before: "li t0," });
  expect(at(3, 12)).toMatchObject({ text: "%reg", first: false });
  expect(at(0, 5)).toBeUndefined();
  expect(at(6, 18)).toBeUndefined();
  expect(wordAt("", { line: 0, character: 0 })).toMatchObject({ text: "", first: true });
  expect(wordAt("li $v0,", { line: 0, character: 7 })).toMatchObject({
    text: "",
    before: "li $v0,",
  });
});

test("the statement of a line, without its label and comment", () => {
  expect(statementOn(TEXT, 5)).toEqual({
    text: "li t0, SIZE",
    range: { start: { line: 5, character: 8 }, end: { line: 5, character: 19 } },
  });
  expect(statementOn("done:  # here", 0).text).toBe("done:");
  expect(statementOn("", 4).text).toBe("");
});

test("a name is a whole word", () => {
  expect(has("add t1, t0, x5", "x5")).toBe(true);
  expect(has("add t1, t0, x51", "x5")).toBe(false);
  expect(has("lw $t0, 0($sp)", "$sp")).toBe(true);
  expect(has("fadd.s ft0, ft0, ft1", "t0")).toBe(false);
});

test("where a program starts", () => {
  expect(entry("nop\nmain: nop")).toBe("");
  expect(entry(".globl main\nf: nop\nmain: nop")).toBe("main");
  expect(entry(".globl f, main\nf: nop\nmain: nop")).toBe("main");
  // `main` is a function there, which the code above calls.
  expect(entry(".globl main\ncall main\nli a7, 10\necall\nmain: ret")).toBe("");
  expect(entry(".globl main\n# call main\nmain: nop\nj main")).toBe("main");
  expect(entry(".global _start\n.globl main\nmain: ret\n_start: call main")).toBe("_start");
  expect(entry(".globl main")).toBe("");
});
