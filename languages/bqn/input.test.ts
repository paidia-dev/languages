import { describe, expect, it } from "vitest";
import { toGlyphs } from "./input.ts";

const KEYS = { r: "↑", x: "𝕩", "-": "÷", '"': "˙", "#": "⍟", " ": "‿" };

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
    it(JSON.stringify(typed), () => expect(toGlyphs(typed, KEYS)).toBe(want));
});
