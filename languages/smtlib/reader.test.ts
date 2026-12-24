import { offsetAt } from "@paidia/protocol";
import { describe, expect, test } from "vitest";
import { bindingsAt } from "./analysis.ts";
import { namedTerms, read, tokenize, wordAt } from "./reader.ts";

const pieces = (text: string) =>
  read(text).map((p) => [p.name, text.slice(p.start, p.end), p.node?.closed]);

describe("the script in pieces", () => {
  test("one piece a command, without the comments between them", () => {
    expect(pieces("; (a)\n(push) #| (b |# (assert\n (> x 1)) (check-sat)")).toEqual([
      ["push", "(push)", true],
      ["assert", "(assert\n (> x 1))", true],
      ["check-sat", "(check-sat)", true],
    ]);
  });

  test("parentheses in strings, quoted symbols and comments do not count", () => {
    expect(pieces('(echo "a "")(") (assert |)|) (assert ; )\n p)')).toEqual([
      ["echo", '(echo "a "")(")', true],
      ["assert", "(assert |)|)", true],
      ["assert", "(assert ; )\n p)", true],
    ]);
  });

  test("text outside a command is a piece of its own, and an unclosed command ends with the text", () => {
    expect(pieces("x y ) (assert (> x 1)\n(check-sat)  ")).toEqual([
      ["", "x y )", undefined],
      ["assert", "(assert (> x 1)\n(check-sat)  ", false],
    ]);
  });

  test("the pieces and their terms cover every token once, whatever the text", () => {
    for (const text of ["((", "))(", '"', "|a", "#|", "(a . b) \u00e9 (", "'()", "#", ":"]) {
      const covered = tokenize(text).filter((t) => t.type !== "comment");
      const parts = read(text);
      for (const t of covered)
        expect(parts.filter((p) => p.start <= t.start && t.end <= p.end)).toHaveLength(1);
    }
  });
});

test("tokens: a negative number is one, a symbol may start with a minus", () => {
  const types = (text: string) => tokenize(text).map((t) => [t.type, text.slice(t.start, t.end)]);
  expect(types("-1 - -x #xff :named 1.5")).toEqual([
    ["number", "-1"],
    ["symbol", "-"],
    ["symbol", "-x"],
    ["number", "#xff"],
    ["keyword", ":named"],
    ["number", "1.5"],
  ]);
});

test("the word at a place, a quoted symbol without its bars", () => {
  const text = "(assert\n (f |a b|))";
  expect(wordAt(text, offsetAt(text, { line: 1, character: 2 }))?.text).toBe("f");
  expect(wordAt(text, offsetAt(text, { line: 1, character: 6 }))?.text).toBe("a b");
  expect(wordAt(text, 0)).toBeUndefined();
});

test("terms nested deeper than a browser's stack", () => {
  const deep = 100_000;
  const text = `${"(let ((y 1)) ".repeat(deep)}(! y :named end)${")".repeat(deep)}`;
  const pieces = read(text);
  expect(namedTerms(pieces[0]?.node).map(({ name }) => name.text)).toEqual(["end"]);
  expect(bindingsAt(text, pieces, text.indexOf("(! y"))).toHaveLength(deep);
});
