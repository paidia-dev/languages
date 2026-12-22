import { describe, expect, it } from "vitest";
import { statements, tokens } from "./tokens.ts";

const kinds = (text: string) =>
  tokens(text)
    .filter((t) => t.type !== "space")
    .map((t) => `${t.type} ${t.text}`);

describe("tokens", () => {
  it("reads literals, names and glyphs", () => {
    expect(kinds(`•Show ¯1.5e3‿'"' "a""b" # c "d`)).toEqual([
      "name •Show",
      "number ¯1.5e3",
      "glyph ‿",
      `character '"'`,
      `string "a""b"`,
      `comment # c "d`,
    ]);
    // Letters outside the first plane are one token.
    expect(kinds("𝕨𝔽𝕩")).toEqual(["glyph 𝕨", "glyph 𝔽", "glyph 𝕩"]);
  });

  it("reads a line's end as a character", () => {
    expect(kinds("a←'\n'")).toEqual(["name a", "glyph ←", "character '\n'"]);
  });

  it("covers the whole text", () => {
    const text = 'a_1←{𝕩+1⋄"x\ny"}\n\\r # e\n"open';
    expect(
      tokens(text)
        .map((t) => t.text)
        .join(""),
    ).toBe(text);
  });
});

describe("statements", () => {
  it("parts a program outside brackets and strings", () => {
    const parts = statements('a←1 ⋄ F←{\n  𝕩+1\n}\n# only a comment\nF "x\n⋄y", 2\n');
    expect(
      parts.map((s) =>
        s.tokens
          .map((t) => t.text)
          .join("")
          .trim(),
      ),
    ).toEqual(["a←1", "F←{\n  𝕩+1\n}", 'F "x\n⋄y"', "2"]);
  });

  it("knows the names a statement defines", () => {
    const defines = (text: string) => statements(text)[0]?.defines;
    expect(defines("a‿b←1‿2")).toEqual(["a", "b"]);
    expect(defines("⟨a, b⟩←c←x")).toEqual(["a", "b", "c"]);
    expect(defines("F←{x←𝕩 ⋄ x}")).toEqual(["F"]);
    expect(defines("a+b")).toEqual([]);
  });

  it("tells an assignment from an expression that holds one", () => {
    const assigns = (text: string) => statements(text)[0]?.assigns;
    for (const yes of ["a←1", "a‿b⇐c", "⟨a, b⟩←c", "a↩2", "a+↩2", "a F↩ 2", "n.x↩1", "a⇐"])
      expect([yes, assigns(yes)]).toEqual([yes, true]);
    for (const no of ["a", "2+a←1", "y+x↩1", "{a←1}", "F 2"])
      expect([no, assigns(no)]).toEqual([no, false]);
  });
});
