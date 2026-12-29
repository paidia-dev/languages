import { describe, expect, it } from "vitest";
import { symbols } from "./symbols.ts";

const TABLES = {
  agda: `module.exports.default = {"t":{"o":{">>":["→"]}},"l":{"e":{"q":{">>":["<","≤"]}},"v":{">>":["∨","v"]}},"(":{">>":["(","⁅"]},"^":{">>":["̂"]}," ":{">>":[" "]},"n":{"l":{">>":["\\n"]}}};`,
  lean: '{ "to": "→", "<>": "⟨$CURSOR⟩", "\\\\": "\\\\", "+ ": "⊹" }',
  rzk: "const unicodeMap = {\n    // Arrows\n    'to': '→',\n    '_1': '₁',\n};\nother: 'x',\n",
};

describe("the symbols of a language, by the table of its own editor", () => {
  it("reads Agda's tree: the first symbol of a name, none that a keyboard has or that only changes others", () => {
    expect(symbols("agda", TABLES.agda, {})).toEqual({ to: "→", lv: "∨" });
  });

  it("reads Lean's names with the place where the reader types on, and Rzk's lines", () => {
    expect(symbols("lean", TABLES.lean, {})).toEqual({ to: "→", "<>": "⟨$0⟩", "\\": "\\" });
    expect(symbols("rzk", TABLES.rzk, {})).toEqual({ to: "→", _1: "₁" });
  });

  it("puts the symbols written by hand in front, and theirs count", () => {
    const made = symbols("agda", TABLES.agda, { leq: "≤", lv: "∣" });
    expect(Object.entries(made)).toEqual([
      ["leq", "≤"],
      ["lv", "∣"],
      ["to", "→"],
    ]);
  });

  it("stops at a table of another form", () => {
    expect(() => symbols("rzk", "{}", {})).toThrow("no table of rzk's in its form");
  });
});
