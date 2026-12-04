import { describe, expect, it } from "vitest";
import { arity, wordAt } from "./lexical.ts";

describe("wordAt", () => {
  it("finds the atom under or just after the cursor", () => {
    const line = "  foo_bar(X) :- baz.";
    expect(wordAt(line, 4)).toEqual({ start: 2, end: 9 });
    expect(wordAt(line, 9)).toEqual({ start: 2, end: 9 });
    expect(wordAt(line, 17)).toEqual({ start: 16, end: 19 });
  });

  it("takes a run of symbol characters as one atom", () => {
    expect(wordAt("X =.. Y", 3)).toEqual({ start: 2, end: 5 });
    expect(wordAt("X #= Y", 3)).toEqual({ start: 2, end: 4 });
  });

  it("finds nothing between tokens", () => {
    expect(wordAt("f(  )", 3)).toBeUndefined();
  });
});

describe("arity", () => {
  const count = (text: string) => arity(text, text.indexOf("("));

  it("counts top-level arguments", () => {
    expect(count("f(a)")).toBe(1);
    expect(count("f(a, b, c)")).toBe(3);
    expect(count("f()")).toBe(0);
  });

  it("ignores commas inside brackets, strings, comments and quoted atoms", () => {
    expect(count("f([a, b], g(c, d), {e, f})")).toBe(3);
    expect(count("f(\"a, b\", 'c, d', e)")).toBe(3);
    expect(count("f(a, % one, two\n b)")).toBe(2);
    expect(count("f(a, /* x, y */ b)")).toBe(2);
    expect(count("f(0',, a)")).toBe(2);
  });

  it("counts across lines and stops at the matching parenthesis", () => {
    expect(count("f(a,\n  b),\n  g(c)")).toBe(2);
  });

  it("is undefined if the call is not closed", () => {
    expect(count("f(a, b")).toBeUndefined();
  });
});
