import { describe, expect, test } from "vitest";
import { messagesIn } from "./engine.ts";
import { placeOf, whyUnknown } from "./messages.ts";
import { type Piece, read } from "./reader.ts";

test("Z3's diagnostic text: errors, warnings, what it does not support", () => {
  expect(
    messagesIn(
      "Z3(2, 11): ERROR: Sort mismatch\nmore of it\nWARNING: careful\nunrelated\nWARNING: (1,59): no variable\n; foo line: 1 position: 2\n",
    ),
  ).toEqual([
    { severity: 1, text: "Sort mismatch\nmore of it", place: { line: 2, column: 11 } },
    { severity: 2, text: "careful\nunrelated" },
    { severity: 2, text: "no variable", place: { line: 1, column: 59 } },
    { severity: 2, text: "unsupported: foo", place: { line: 1, column: 2 } },
  ]);
});

describe("the place of a message", () => {
  const at = (text: string, line: number, column: number, piece = 0) => {
    const span = placeOf(text, read(text)[piece] as Piece, { line, column });
    return text.slice(span.start, span.end);
  };

  test("the first line counts from 1, the others from 0", () => {
    expect(at("(push) (assert yes)", 1, 9, 1)).toBe("yes");
    expect(at("(assert\n  yes)", 2, 2)).toBe("yes");
  });

  test("after a line break in a string, a line counts from 1", () => {
    expect(at('(assert (= s "a\nb" yes))', 2, 4)).toBe("yes");
  });

  test("columns are bytes", () => {
    expect(at("(assert (= |\u00e9\u{1f600}| yes))", 1, 21)).toBe("yes");
  });

  test("a parenthesis stands for its list; past the end, the last token", () => {
    expect(at("(assert (> 1 (f 2)))", 1, 14)).toBe("(f 2)");
    // Z3 names an application of the wrong sorts by its end.
    expect(at("(assert (> 1 (f 2) 3))", 1, 18)).toBe("(f 2)");
    expect(at("(assert (> 1 (f 2) 3))", 1, 21)).toBe("(> 1 (f 2) 3)");
    expect(at("(assert (> 1", 1, 13)).toBe("1");
    expect(at("(assert (> 1\n", 9, 9)).toBe("1");
  });
});

test("why a check-sat is unknown", () => {
  expect(whyUnknown("canceled", 20_010, 20_000)).toBe("stopped at the time limit of 20 seconds");
  expect(whyUnknown("timeout", 900, 20_000)).toBe("stopped at a limit the script sets");
  expect(whyUnknown("(incomplete quantifiers)", 10, 20_000)).toBe("incomplete quantifiers");
  expect(
    whyUnknown(
      "smt tactic failed to show goal to be sat/unsat (incomplete quantifiers)",
      10,
      20_000,
    ),
  ).toBe("incomplete quantifiers");
  expect(whyUnknown("smt tactic failed to show goal to be sat/unsat memout", 10, 20_000)).toBe(
    "stopped at the memory limit",
  );
});
