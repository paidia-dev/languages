import { describe, expect, it } from "vitest";
import { helpPage, keyMap, systemValues, withCases } from "./help.ts";

describe("helpPage", () => {
  it("reads the glyphs, the names and the text", () => {
    const page = [
      "*View this file with results and syntax highlighting [here](https://example.org).*",
      "",
      "# Up Arrow (`↑`)",
      "",
      "## `↑ 𝕩`: Prefixes",
      "[→full documentation](../doc/take.md#prefixes)",
      "",
      "Prefixes of `𝕩`, [pervasive](../doc/arithmetic.md#pervasion), as [Pick](first_pick.md#pick).",
      "",
      "        ↑ 1‿2",
      "",
      "        ↑ 3",
      "",
      "## `𝕨 ↑ 𝕩`: Take",
      "",
    ].join("\n");
    expect(helpPage(page)).toEqual({
      glyphs: ["↑"],
      glyph: {
        names: ["Prefixes", "Take"],
        help: [
          "**`↑ 𝕩`: Prefixes**",
          "",
          "[full documentation](https://mlochbaum.github.io/BQN/doc/take.html#prefixes)",
          "",
          "Prefixes of `𝕩`, [pervasive](https://mlochbaum.github.io/BQN/doc/arithmetic.html#pervasion), as [Pick](https://mlochbaum.github.io/BQN/help/first_pick.html#pick).",
          "",
          "```bqn",
          "↑ 1‿2",
          "↑ 3",
          "```",
          "",
          "**`𝕨 ↑ 𝕩`: Take**",
        ].join("\n"),
      },
    });
  });

  it("reads titles with two glyphs, and with a backquote", () => {
    expect(helpPage("# Comma (`,`) and Diamond (`⋄`)").glyphs).toEqual([",", "⋄"]);
    expect(helpPage("# Grave (`` ` ``)").glyphs).toEqual(["`"]);
  });
});

it("withCases gives a special name's other case its page", () => {
  const page = { names: ["Left Argument"], help: "" };
  expect(Object.keys(withCases({ 𝕨: page }))).toEqual(["𝕨", "𝕎"]);
});

it("keyMap reads Readline's bindings and keeps those that give a glyph", () => {
  const inputrc = [
    '"\\\\\\\\" "\\\\"',
    '"\\\\r" "↑"',
    '"\\\\\\"" "˙"',
    '"\\\\7" "7"',
    '"\\\\P" "⍳"',
  ];
  expect(keyMap(inputrc.join("\n"), { "↑": 1, "˙": 1 })).toEqual({ r: "↑", '"': "˙" });
});

it("systemValues describes each value CBQN has", () => {
  const cbqn =
    "| `•Show` | |\n| `•SH` | |\n| `•math` | Fields: `Sin` |\n\n## `•Cmp`\n\nCompare. Fast.\n";
  const spec = "| `•Show` | Print argument value\nThe namespace `•math` has functions. More.\n";
  expect(systemValues(cbqn, spec, ["•SH"])).toEqual({
    "•Show": "Print argument value",
    "•math": "The namespace `•math` has functions.",
    "•Cmp": "Compare.",
  });
});
