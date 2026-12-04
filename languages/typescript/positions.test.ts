import { describe, expect, test } from "vitest";
import { lineStarts, offsetAt, positionAt } from "./positions.ts";

describe("positions", () => {
  const text = "ab\ncd\r\nef";
  const starts = lineStarts(text);

  test("each of \\n, \\r\\n and \\r is one line break", () => {
    expect(starts).toEqual([0, 3, 7]);
    expect(lineStarts("a\rb")).toEqual([0, 2]);
  });

  test("an offset is a line and a column, and back", () => {
    expect(positionAt(starts, 0)).toEqual({ line: 0, character: 0 });
    expect(positionAt(starts, 4)).toEqual({ line: 1, character: 1 });
    expect(positionAt(starts, 9)).toEqual({ line: 2, character: 2 });
    for (const offset of [0, 1, 2, 3, 4, 5, 7, 8, 9])
      expect(offsetAt(text, starts, positionAt(starts, offset))).toBe(offset);
  });

  test("a position past the end of a line or the text is clamped", () => {
    expect(offsetAt(text, starts, { line: 0, character: 99 })).toBe(2);
    expect(offsetAt(text, starts, { line: 9, character: 99 })).toBe(text.length);
    expect(offsetAt(text, starts, { line: -1, character: -1 })).toBe(0);
  });
});
