import { describe, expect, it } from "vitest";
import type { Reference } from "./help.ts";
import { glyphCompletion, toGlyphs } from "./input.ts";

const reference: Reference = {
  keys: { r: "↑", x: "𝕩", "-": "÷", '"': "˙", "#": "⍟", " ": "‿" },
  glyphs: { "↑": { names: ["Prefixes", "Take"], help: "" }, "÷": { names: ["Divide"], help: "" } },
  system: {},
};

describe("toGlyphs", () => {
  const cases = {
    "{\\x\\-2}\\r1\\ 2": "{𝕩÷2}↑1‿2",
    // A key that would open a string or a comment.
    '\\"a\\#b "c"': '˙a⍟b "c"',
    // Where a `\` is itself, or its key gives nothing.
    "\"\\x\" '\\' # \\x\n\\x": "\"\\x\" '\\' # \\x\n𝕩",
    "\\?\\": "\\?\\",
  };
  for (const [typed, want] of Object.entries(cases))
    it(JSON.stringify(typed), () => expect(toGlyphs(typed, reference.keys)).toBe(want));
});

describe("glyphCompletion", () => {
  const labels = (line: string) =>
    glyphCompletion(line, { line: 0, character: line.length }, reference)?.map((i) => i.label);

  it("offers the glyph of a key, and glyphs by the names of what they do", () => {
    expect(labels("a\\-")).toEqual(["- ÷"]);
    expect(labels("a\\r")).toEqual(["r ↑", "Prefixes ↑", "Take ↑", "Divide ÷"]);
    expect(labels("a\\")).toHaveLength(9);
    expect(labels("\\tak")).toEqual(["Prefixes ↑", "Take ↑", "Divide ÷"]);
  });

  it("replaces the prefix with what follows it", () => {
    expect(glyphCompletion("a\\r", { line: 2, character: 3 }, reference)?.[0]?.textEdit).toEqual({
      range: { start: { line: 2, character: 1 }, end: { line: 2, character: 3 } },
      newText: "↑",
    });
  });

  it("leaves everything else to the names", () => {
    for (const line of ["", "ab", "\\r a", '"\\r', "# \\r"]) expect(labels(line)).toBeUndefined();
  });
});
