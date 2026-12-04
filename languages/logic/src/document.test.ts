import { describe, expect, test } from "vitest";
import { lineStarts, offsetAt, parseDocument, positionAt } from "./document.ts";

describe("a cell's text", () => {
  test("a comment is blanked to spaces of the same length, so that positions stay", () => {
    const source = "% a note\n  % another\na -> b |- c\n";
    const doc = parseDocument(source);
    expect(doc.body.length).toBe(source.length);
    expect(doc.body).toBe(`${" ".repeat(8)}\n${" ".repeat(11)}\na -> b |- c\n`);
    expect(doc.empty).toBe(false);
  });

  test("a `%` inside a line is no comment", () => {
    expect(parseDocument("a % b").body).toBe("a % b");
  });

  test("the pragma names its words, with offsets in the document", () => {
    const source = "\n% fragment: intuitionistic first-order\np";
    const doc = parseDocument(source);
    const words = doc.pragma?.words ?? [];
    expect(words.map((w) => w.text)).toEqual(["intuitionistic", "first-order"]);
    for (const w of words) expect(source.slice(w.start, w.end)).toBe(w.text);
    expect(doc.pragma?.from).toBe(source.indexOf(":") + 1);
  });

  test("only the first pragma counts, and the keyword is case-insensitive", () => {
    const doc = parseDocument("% Fragment: S4\n% fragment: K\n");
    expect(doc.pragma?.words.map((w) => w.text)).toEqual(["S4"]);
    expect(doc.empty).toBe(true);
  });

  test("words may be separated by commas", () => {
    const doc = parseDocument("% fragment: affine, mix\n");
    expect(doc.pragma?.words.map((w) => w.text)).toEqual(["affine", "mix"]);
  });

  test("positions are lines and UTF-16 columns, and back", () => {
    const text = "ab\n𝒜c\nd";
    const starts = lineStarts(text);
    expect(positionAt(starts, 4)).toEqual({ line: 1, character: 1 });
    for (const offset of [0, 2, 3, 5, 6, 7])
      expect(offsetAt(text, starts, positionAt(starts, offset))).toBe(offset);
  });
});
