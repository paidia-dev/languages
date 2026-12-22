import { describe, expect, it } from "vitest";
import { boundIn, illegalAt, nameAt, namesOf } from "./names.ts";

const names = (text: string) => namesOf(text).map((n) => n.name);

describe("namesOf", () => {
  it("gives the names without the words, numbers, strings and comments", () => {
    expect(names("apply ctx_mem to H1 *H2 with X = s z.")).toEqual([
      "ctx_mem",
      "H1",
      "H2",
      "X",
      "s",
      "z",
    ]);
    expect(names('Specification "eval". % by hand')).toEqual([]);
    expect(names("a /* b /* c */ d */ e")).toEqual(["a", "e"]);
  });

  it("reads a name as Abella's lexer does", () => {
    expect(names("sub-red x' =foo n1/2")).toEqual(["sub-red", "x'", "=foo", "n1/2"]);
  });
});

describe("nameAt", () => {
  it("gives the name an offset is in or right after", () => {
    expect(nameAt("case H1.", 5)?.name).toBe("H1");
    expect(nameAt("case H1.", 7)?.name).toBe("H1");
    expect(nameAt("case H1.", 8)).toBeUndefined();
  });
});

describe("boundIn", () => {
  it("gives what a quantifier and an abstraction bind", () => {
    expect([...boundIn("forall L (T : ty), nabla x, of x T -> exists U, U = T")].sort()).toEqual([
      "L",
      "T",
      "U",
      "ty",
      "x",
    ]);
    expect([...boundIn("pi x\\ of x T => of (R x) U")]).toEqual(["x"]);
  });

  it("does not take a disjunction for an abstraction", () => {
    expect([...boundIn("A \\/ B")]).toEqual([]);
  });
});

describe("illegalAt", () => {
  it("finds the first character outside comments that is not ASCII", () => {
    const text = "% λ\n/* λ */ Theorem λ";
    expect(illegalAt(text, 0)).toBe(text.lastIndexOf("λ"));
    expect(illegalAt("% λ\n", 0)).toBeUndefined();
  });
});
