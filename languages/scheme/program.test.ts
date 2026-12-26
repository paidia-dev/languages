import { describe, expect, it } from "vitest";
import { definitions, isBoundAround, isRulesDefinition } from "./program.ts";
import { read } from "./reader.ts";

const form = (text: string) => {
  const [first] = read(text).forms;
  if (!first) throw new Error("no form");
  return first;
};

describe("isRulesDefinition", () => {
  it("accepts a syntax-rules macro", () => {
    expect(isRulesDefinition(form("(define-syntax m (syntax-rules () ((_ x) x)))"))).toBe(true);
  });

  it("refuses a transformer that is a procedure, and other forms", () => {
    expect(
      isRulesDefinition(form("(define-syntax m (er-macro-transformer (lambda (f r c) f)))")),
    ).toBe(false);
    expect(isRulesDefinition(form("(define-syntax m (lambda (x) x))"))).toBe(false);
    expect(isRulesDefinition(form("(define-syntax m other)"))).toBe(false);
    expect(isRulesDefinition(form("(define (f x) (+ x 1))"))).toBe(false);
    expect(isRulesDefinition(form("(begin (define-syntax m (syntax-rules ())))"))).toBe(false);
  });
});

describe("definitions", () => {
  it("finds the names define and define-values bind", () => {
    const names = (text: string) => definitions(form(text)).map((d) => d.atom.text);
    expect(names("(define x 1)")).toEqual(["x"]);
    expect(names("(define ((curried a) b) a)")).toEqual(["curried"]);
    expect(names("(begin (define a 1) (define (b) 2))")).toEqual(["a", "b"]);
    expect(names("(define-values (p q . r) (values 1 2))")).toEqual(["p", "q", "r"]);
  });
});

describe("isBoundAround", () => {
  const bound = (marked: string) => {
    const offset = marked.indexOf("^");
    return isBoundAround(form(marked.replace("^", "")), "x", offset);
  };
  it("finds a parameter, a let and a definition of a body around a place", () => {
    for (const text of [
      "(define (g x) (+ x^ 1))",
      "(define ((g x) y) x^)",
      "(lambda (y . x) x^)",
      "(let ((x 1)) x^)",
      "(let x ((n 1)) (x^ n))",
      "(do ((x 0 (+ x 1))) ((= x^ 2)))",
      "(let-values (((x y) (f))) x^)",
      "(guard (x (#t x^)) 1)",
      "(case-lambda ((x) x^))",
      "(define-syntax m (syntax-rules () ((_ x) x^)))",
      "(define (g) (define x 1) x^)",
      "(run* (x) (== x^ 1))",
    ])
      expect(bound(text), text).toBe(true);
  });
  it("finds none beside such a form, nor what the top level defines", () => {
    for (const text of [
      "(define x^ 1)",
      "(begin (define x 1) (display x^))",
      "(define (x^ n) (x n))",
      "(list (lambda (x) x) x^)",
    ])
      expect(bound(text), text).toBe(false);
  });
});
