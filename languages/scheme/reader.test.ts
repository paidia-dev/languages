import { describe, expect, it } from "vitest";
import { atomAt, atoms, Lines, read } from "./reader.ts";

const spans = (text: string) => read(text).forms.map((f) => text.slice(f.start, f.end));

describe("read", () => {
  it("splits top-level forms and skips comments", () => {
    const text = '; one\n(define x 1) #| block #| nested |# |# \'sym #;(skipped) "s" 42';
    const result = read(text);
    expect(result.errors).toEqual([]);
    expect(spans(text)).toEqual(["(define x 1)", "'sym", '"s"', "42"]);
  });

  it("reads characters, vectors, bytevectors, labels and directives", () => {
    const text =
      '#\\( #\\space #\\x41 #(1 2) #u8(1 2) #0=(a . #0#) #!fold-case #true #e1.5 "a\\"b"';
    const result = read(text);
    expect(result.errors).toEqual([]);
    expect(result.forms).toHaveLength(10);
  });

  it("keeps strings, characters and bars from ending a form", () => {
    const text = '(f "a)" |b c| #\\) #\\()';
    const result = read(text);
    expect(result.errors).toEqual([]);
    expect(spans(text)).toEqual([text]);
  });

  it("names square brackets, which Chibi reads as symbols, once", () => {
    const text = "(let ([a 1] [b 2]) a)";
    const { errors, forms } = read(text);
    expect(errors).toEqual([
      { start: 6, end: 7, message: "Chibi-Scheme does not read [ ] as parentheses: write ( )" },
    ]);
    expect(read('(display "[" #\\[)').errors).toEqual([]);
    expect(read("#;(a [b]) 1").errors).toEqual([]);
    expect(forms).toHaveLength(1);
    const [form] = forms;
    expect(form).toMatchObject({ type: "list", closed: true });
    expect((form as { items: unknown[] }).items).toHaveLength(3);
  });

  it("reads a datum label with its datum, and a shebang line as a comment", () => {
    const text = "#!/usr/bin/env chibi-scheme\n#0=(a . #0#) (b)";
    const { errors, forms } = read(text);
    expect(errors).toEqual([]);
    expect(forms.map((f) => text.slice(f.start, f.end))).toEqual(["#0=(a . #0#)", "(b)"]);
  });

  it("reports an unclosed list at its opening parenthesis", () => {
    const text = "(define (f x)\n  (+ x 1)\n";
    const { errors, forms } = read(text);
    expect(errors).toEqual([{ start: 0, end: 1, message: "missing ) for this (" }]);
    expect(forms[0]).toMatchObject({ type: "list", closed: false, end: text.length });
  });

  it("reports a stray closing parenthesis and goes on", () => {
    const { errors, forms } = read("(a))\n(b)");
    expect(errors).toEqual([{ start: 3, end: 4, message: ") with no open parenthesis" }]);
    expect(forms).toHaveLength(2);
  });

  it("reports an unterminated string, block comment and bad syntax", () => {
    expect(read('(display "abc').errors.map((e) => e.message)).toContain("unterminated string");
    expect(read("#| never ends").errors).toEqual([
      { start: 0, end: 2, message: "unterminated block comment (#| without |#)" },
    ]);
    expect(read("#q").errors[0]?.message).toBe("#q is not valid syntax");
    expect(read("#\\bogus").errors[0]?.message).toBe("#\\bogus is not a character");
    expect(read("(a . b #;)").errors[0]?.message).toContain("datum comment");
  });

  it("counts UTF-16 code units", () => {
    const text = '"λ😀" x';
    expect(spans(text)).toEqual(['"λ😀"', "x"]);
  });
});

describe("atoms", () => {
  it("marks quoted data", () => {
    const [form] = read("(f 'a (quote b) `(c ,d) e)").forms;
    if (!form) throw new Error("no form");
    expect([...atoms(form)].map(({ atom, quoted }) => `${atom.text}${quoted ? "'" : ""}`)).toEqual([
      "f",
      "a'",
      "quote",
      "b'",
      "c'",
      "d",
      "e",
    ]);
  });

  it("finds the atom at an offset", () => {
    const [form] = read("(define (fact n) n)").forms;
    if (!form) throw new Error("no form");
    expect(atomAt(form, 10)?.text).toBe("fact");
    expect(atomAt(form, 12)?.text).toBe("fact");
    expect(atomAt(form, 0)).toBeUndefined();
  });
});

describe("Lines", () => {
  it("converts both ways", () => {
    const lines = new Lines("ab\ncd\n\nef");
    expect(lines.position(4)).toEqual({ line: 1, character: 1 });
    expect(lines.offset({ line: 3, character: 1 })).toBe(8);
    expect(lines.offset({ line: 9, character: 9 })).toBe(9);
  });
});
