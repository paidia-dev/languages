import { describe, expect, it } from "vitest";
import { between, fromOffset, splitLines } from "./positions.ts";

describe("positions", () => {
  it("slices a range across lines", () => {
    const lines = splitLines("p(X) :-\n    q(X),\n    r.\n");
    const range = { start: { line: 0, character: 0 }, end: { line: 2, character: 6 } };
    expect(between(lines, range)).toBe("p(X) :-\n    q(X),\n    r.");
  });

  it("turns an offset in code points into a UTF-16 position", () => {
    const lines = splitLines("ab\n\u{1F600}cd\n");
    expect(fromOffset(lines, 0)).toEqual({ line: 0, character: 0 });
    expect(fromOffset(lines, 2)).toEqual({ line: 0, character: 2 });
    expect(fromOffset(lines, 3)).toEqual({ line: 1, character: 0 });
    expect(fromOffset(lines, 4)).toEqual({ line: 1, character: 2 });
    expect(fromOffset(lines, 5)).toEqual({ line: 1, character: 3 });
  });

  it("counts a tab as one character and ends at the text's end", () => {
    const lines = splitLines("\tp.\n\tq.");
    expect(fromOffset(lines, 5)).toEqual({ line: 1, character: 1 });
    expect(fromOffset(lines, 99)).toEqual({ line: 1, character: 3 });
  });
});
