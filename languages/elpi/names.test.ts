import { describe, expect, it } from "vitest";
import { namesOf, variablesAt } from "./names.ts";

const TEXT = `kind term, ty type.
type app term -> term.
pred of i:term, o:ty.
of (app F) T :- of F T, print "pred no". % pred not
func std-len list A -> int.
namespace own {
  pred inner i:int.
  inner X :- { new_int Y }, X = Y.
}
macro @m X :- foo X.
loose 1.
`;

describe("namesOf", () => {
  const names = new Map(namesOf(TEXT).map((n) => [n.name, n]));

  it("finds what is declared, with its declaration", () => {
    expect([...names.keys()]).toEqual([
      "term",
      "ty",
      "app",
      "of",
      "std-len",
      "own.inner",
      "@m",
      "loose",
    ]);
    expect(names.get("of")).toEqual({ name: "of", kind: "pred", detail: "pred of i:term, o:ty" });
    expect(names.get("own.inner")?.detail).toBe("pred inner i:int");
    expect(names.get("loose")).toEqual({ name: "loose", kind: "rule" });
  });
});

describe("variablesAt", () => {
  it("lists those of the rule, but not the word at the place", () => {
    const text = "p One.\nq Two Thr :- p Two, r Th.\ns Four.\n";
    const at = text.indexOf("Th.") + 2;
    expect(variablesAt(text, at).map((n) => n.name)).toEqual(["Two", "Thr"]);
  });
});
