import { describe, expect, test } from "vitest";
import { blank, cursorAt, declared, inside, wordAt } from "./scan.ts";

describe("comments and strings", () => {
  test("blank keeps offsets and lines, and the quotes", () => {
    const text = 'a = "x y" -- c\nb = [[l1\nl2]] c --[==[ z ]==] d';
    const out = blank(text);
    expect(out).toHaveLength(text.length);
    expect(out.split("\n")).toHaveLength(3);
    expect(out).toContain('a = "   "');
    expect(out).not.toContain("l1");
    expect(out).toContain("c ");
    expect(out.endsWith(" d")).toBe(true);
  });

  test("a position is inside a string or comment, or not", () => {
    const text = 'x = "ab" -- note\ny = 1';
    expect(inside(text, 0)).toBe(false);
    expect(inside(text, 5)).toBe(true);
    expect(inside(text, 8)).toBe(false);
    expect(inside(text, 12)).toBe(true);
    expect(inside(text, text.indexOf("\n"))).toBe(true);
    expect(inside(text, text.length)).toBe(false);
    expect(inside("s = 'open", 9)).toBe(true);
    expect(inside("--[[ a\nb ]] c", 10)).toBe(true);
    expect(inside("--[[ a\nb ]] c", 13)).toBe(false);
  });
});

describe("the cursor", () => {
  test("a prefix, a qualifier and a method call", () => {
    expect(cursorAt("pri", 3)).toEqual({ prefix: "pri", start: 0, method: false });
    expect(cursorAt("string.re", 9)).toEqual({
      prefix: "re",
      start: 7,
      qualifier: "string",
      method: false,
    });
    expect(cursorAt('("x"):up', 8)).toEqual({ prefix: "up", start: 6, method: true });
    expect(cursorAt("s:up", 4)).toEqual({ prefix: "up", start: 2, qualifier: "s", method: true });
  });

  test("none in a comment, a string, a number or a concatenation", () => {
    expect(cursorAt("-- pri", 6)).toBeUndefined();
    expect(cursorAt('x = "pri', 8)).toBeUndefined();
    expect(cursorAt("x = 12", 6)).toBeUndefined();
    expect(cursorAt("a..b", 4)).toEqual({ prefix: "b", start: 3, method: false });
  });

  test("the word under the pointer, with its qualifier", () => {
    expect(wordAt("x = string.rep(a)", 12)).toEqual({
      word: "rep",
      start: 11,
      end: 14,
      qualifier: "string",
    });
    expect(wordAt("print(x)", 2)).toEqual({ word: "print", start: 0, end: 5 });
    expect(wordAt("-- print", 5)).toBeUndefined();
    expect(wordAt("x = 1", 4)).toBeUndefined();
  });
});

describe("declared names", () => {
  const found = declared(
    [
      "local a, b <const> = 1, 2",
      "local function greet(name, ...)",
      "  return name",
      "end",
      "function Account:deposit(n) end",
      "total = 0",
      "for i, v in ipairs(t) do end",
      "for j = 1, 3 do end",
      "local f = function(p) end",
      "global <const> limit = 10",
      '-- local hidden = 1\nlocal s = "local also = 2"',
    ].join("\n"),
  );
  const by = (name: string) => found.find((d) => d.name === name);

  test("locals, functions with their signatures, parameters, loop variables and globals", () => {
    expect(by("a")?.kind).toBe("variable");
    expect(by("b")?.kind).toBe("variable");
    expect(by("greet")).toMatchObject({
      kind: "function",
      signature: "function greet(name, ...)",
      line: 1,
    });
    expect(by("name")?.kind).toBe("parameter");
    expect(by("self")?.kind).toBe("parameter");
    expect(by("n")?.kind).toBe("parameter");
    expect(by("total")).toMatchObject({ kind: "variable", line: 5 });
    expect(by("i")?.kind).toBe("variable");
    expect(by("v")?.kind).toBe("variable");
    expect(by("j")?.kind).toBe("variable");
    expect(by("f")).toMatchObject({ kind: "function", signature: "function f(p)" });
    expect(by("limit")?.kind).toBe("variable");
  });

  test("a method is not a name of its own; a comment or string declares nothing", () => {
    expect(by("deposit")).toBeUndefined();
    expect(by("hidden")).toBeUndefined();
    expect(by("also")).toBeUndefined();
    expect(by("const")).toBeUndefined();
  });
});
