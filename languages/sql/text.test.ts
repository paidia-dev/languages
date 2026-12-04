import { describe, expect, test } from "vitest";
import { lineStarts, nameOf, offsetAt, positionAt, skipTrivia, tokenize } from "./text.ts";

describe("tokenize", () => {
  const kinds = (text: string) => tokenize(text).map((t) => `${t.kind}:${t.text}`);

  test("words, strings, quoted names, numbers and operators", () => {
    expect(kinds(`select "a b", 'it''s', [x] || 1.5e-3 ->> $p;`)).toEqual([
      "word:select",
      'quoted:"a b"',
      "punct:,",
      "string:'it''s'",
      "punct:,",
      "quoted:[x]",
      "punct:||",
      "number:1.5e-3",
      "punct:->>",
      "param:$p",
      "punct:;",
    ]);
  });

  test("comments are tokens; an unterminated string or comment runs to the end", () => {
    expect(kinds("a -- x\nb /* y */ 'z")).toEqual([
      "word:a",
      "comment:-- x",
      "word:b",
      "comment:/* y */",
      "string:'z",
    ]);
    expect(kinds("/* open")).toEqual(["comment:/* open"]);
  });

  test("names are unquoted and lower-cased", () => {
    const [a, b, c, d] = tokenize('Foo "B""r" `Q` [S p]');
    expect([a, b, c, d].map((t) => (t ? nameOf(t) : undefined))).toEqual([
      "foo",
      'b"r',
      "q",
      "s p",
    ]);
  });

  test("skipTrivia passes whitespace, comments and, if asked, semicolons", () => {
    const text = " -- a\n /* b */ ;; x";
    expect(skipTrivia(text, 0)).toBe(text.indexOf(";"));
    expect(skipTrivia(text, 0, true)).toBe(text.indexOf("x"));
  });
});

describe("positions", () => {
  const text = "ab\ncd\r\nef";
  const starts = lineStarts(text);

  test("an offset is a line and a column, and back", () => {
    expect(starts).toEqual([0, 3, 7]);
    for (const offset of [0, 1, 2, 3, 4, 5, 7, 8, 9])
      expect(offsetAt(text, starts, positionAt(starts, offset))).toBe(offset);
  });

  test("a column past the end of a line stops before its line break", () => {
    expect(offsetAt(text, starts, { line: 0, character: 9 })).toBe(2);
    expect(offsetAt(text, starts, { line: 1, character: 9 })).toBe(5);
    expect(offsetAt(text, starts, { line: 2, character: 9 })).toBe(9);
    expect(offsetAt(text, starts, { line: 9, character: 0 })).toBe(7);
  });
});
