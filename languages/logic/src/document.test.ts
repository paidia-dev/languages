import { describe, expect, test } from "vitest";
import { parseDocument } from "./document.ts";

describe("a cell's text", () => {
  test("a comment is blanked to spaces of the same length, so that positions stay", () => {
    const source = "% a note\n  % another\na -> b |- c\n";
    const doc = parseDocument(source);
    expect(doc.body.length).toBe(source.length);
    expect(doc.body).toBe(`${" ".repeat(8)}\n${" ".repeat(11)}\na -> b |- c\n`);
    expect(doc.empty).toBe(false);
  });

  test("a comment may follow the text of a line, and is no pragma there", () => {
    const doc = parseDocument("a % fragment: K\nb");
    expect(doc.body).toBe(`a ${" ".repeat(13)}\nb`);
    expect(doc.pragma).toBeUndefined();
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
});
