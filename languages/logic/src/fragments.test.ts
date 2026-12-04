import { describe, expect, test } from "vitest";
import type { Word } from "./document.ts";
import { calculus, lambda, linearLogic, logic, modalLogic, resolve } from "./fragments.ts";

const words = (text: string): Word[] =>
  [...text.matchAll(/\S+/g)].map((m) => ({
    text: m[0],
    start: m.index,
    end: m.index + m[0].length,
  }));

const named = (vocabulary: Parameters<typeof resolve>[0], text: string) => {
  const found = resolve(vocabulary, words(text));
  return found && "name" in found ? found.name : found;
};

describe("a pragma's words", () => {
  test("no words, or only qualifiers: the default stands", () => {
    expect(resolve(logic, [])).toBeUndefined();
    expect(resolve(logic, words("first-order propositional"))).toBeUndefined();
  });

  test("a logic, with qualifiers ignored", () => {
    expect(named(logic, "intuitionistic first-order")).toBe("intuitionistic");
    expect(named(logic, "Minimal")).toBe("minimal");
  });

  test("a mode may be written as separate words, in either order", () => {
    expect(named(linearLogic, "intuitionistic affine")).toBe("intuitionistic-affine");
    expect(named(linearLogic, "mix affine")).toBe("affine-mix");
    expect(named(linearLogic, "lambek*")).toBe("lambek-star");
  });

  test("a modal system by name, or by its axioms", () => {
    expect(named(modalLogic, "s4")).toBe("S4");
    expect(named(modalLogic, "KT4")).toBe("S4");
    expect(named(modalLogic, "KD45")).toBe("KD45");
    expect(named(modalLogic, "KXY")).toBe("KXY");
  });

  test("a λ-calculus, with its aliases and modifiers", () => {
    expect(named(lambda, "simply typed")).toBe("simple");
    expect(named(lambda, "system f linear")).toBe("system-f-linear");
    expect(named(lambda, "untyped affine")).toBe("untyped-affine");
  });

  test("a calculus by its file's name", () => {
    expect(named(calculus, "nj")).toBe("NJ");
    expect(named(calculus, "natural deduction nk")).toBe("NK");
  });

  test("an unknown word is an error over the words, naming the choices", () => {
    const found = resolve(logic, words("  fuzzy  logic"));
    expect(found && "error" in found).toBe(true);
    if (found && "error" in found) {
      expect(found.start).toBe(2);
      expect(found.end).toBe(14);
      expect(found.error).toContain("classical, intuitionistic, minimal");
    }
  });
});
