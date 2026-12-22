import { describe, expect, it } from "vitest";
import { completion, hover } from "./docs.ts";
import { read } from "./guide.ts";
import { tokenAt } from "./tokens.ts";

const GUIDE = read(`<p>Not a term.</p><dl>
  <dt><code>sum <var>expr</var> <var>expr</var></code>
  <dt><code>(sum <var>expr</var> <var>...</var>)</code>
  <dt><code><var>expr</var> + <var>expr</var></code>
  <dt><code>minus <var>expr</var></code>
  <dd>Add &amp; negate; see <code>product</code>.
  <dd class=example>show sum 1 2</dd>
</dl><h4>Next</h4>`);
const TEXT = "to square :side [:pen 1]\n  forward :side\nend\nsquare 5\n";

describe("hover", () => {
  it("shows the guide's forms, description and example", () => {
    expect(hover("SUM", TEXT, GUIDE)).toBe(
      "```logo\nsum expr expr\n(sum expr ...)\n```\n\nAdd & negate; see `product`.\n\n```logo\nshow sum 1 2\n```",
    );
    expect(hover("minus", TEXT, GUIDE)).toContain("```logo\nminus expr\n```");
    expect(hover("constructor", TEXT, GUIDE)).toBeNull();
  });

  it("shows a procedure of the program by its TO", () => {
    expect(hover("Square", TEXT, GUIDE)).toBe(
      "```logo\nto square :side [:pen 1]\n```\n\nDefined on line 1.",
    );
  });

  it("finds the word at a place in nested lists", () => {
    const text = "repeat 2 [if :a [fd 10]] ; fd";
    expect(tokenAt(text, text.indexOf("fd") + 1)?.text).toBe("fd");
    expect(tokenAt(text, text.length)).toBeUndefined();
  });
});

describe("completion", () => {
  it("offers variables and the program's procedures before jslogo's", () => {
    const at = { line: 4, character: 0 };
    const items = completion(TEXT, ["sum", "square"], GUIDE, { start: at, end: at });
    expect(items.map((i) => i.label)).toEqual([":side", ":pen", "square", "sum", "end"]);
    expect(items[3]?.detail).toBe("sum expr expr  (sum expr ...)");
  });
});
