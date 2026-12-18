import { describe, expect, test } from "vitest";
import { documentPath, haskellString } from "./commands.ts";
import { parseMessage, parseResponses, toPosition } from "./messages.ts";
import { nameAt, nameSpans, namesIn } from "./names.ts";

const FILE = "/home/playground/T.agda";

describe("parseMessage", () => {
  test("a message on one line", () => {
    const m = parseMessage(
      `${FILE}:6.7-8: error: [NotInScope]\nNot in scope:\n  y at ${FILE}:6.7-8\nwhen scope checking y`,
      FILE,
    );
    expect(m).toMatchObject({
      severity: "error",
      code: "NotInScope",
      range: { line: 6, column: 7, endLine: 6, endColumn: 8 },
    });
    expect(m.text.startsWith("Not in scope:")).toBe(true);
  });

  test("a message over several lines", () => {
    const m = parseMessage(`${FILE}:3.1-5.4: error: [ParseError]\nbad`, FILE);
    expect(m.range).toEqual({ line: 3, column: 1, endLine: 5, endColumn: 4 });
  });

  test("a warning with a flag instead of a code", () => {
    const m = parseMessage(`${FILE}:2.1-5: warning: -W[no]UnreachableClauses\nUnreachable`, FILE);
    expect(m).toMatchObject({ severity: "warning", code: "-W[no]UnreachableClauses" });
  });

  test("a message about another file has no range in this one", () => {
    const m = parseMessage("/std/src/Data/Nat.agda:4.1-2: error: [ParseError]\nx", FILE);
    expect(m.range).toBeUndefined();
    expect(m.text).toContain("/std/src/Data/Nat.agda");
  });

  test("a message with no location", () => {
    const m = parseMessage(
      "error: [Interaction.NoSuchInteractionPoint]\nUnknown interaction point ?5",
      FILE,
    );
    expect(m).toMatchObject({ severity: "error", code: "Interaction.NoSuchInteractionPoint" });
    expect(m.range).toBeUndefined();
  });
});

describe("parseResponses", () => {
  const line = (v: unknown) => JSON.stringify(v);
  test("one response per prompt, with its goal and answer", () => {
    const goal = { id: 0, range: [{ start: { line: 7, col: 11 }, end: { line: 7, col: 12 } }] };
    const responses = parseResponses(
      [
        `JSON> ${line({ kind: "Status", status: {} })}`,
        line({ kind: "RunningInfo", message: "Checking T (/home/playground/T.agda).\n" }),
        line({
          kind: "DisplayInfo",
          info: {
            kind: "AllGoalsWarnings",
            errors: [],
            warnings: [],
            invisibleGoals: [],
            visibleGoals: [{ kind: "OfType", constraintObj: goal, type: "N" }],
          },
        }),
        `JSON> ${line({ kind: "DisplayInfo", info: { kind: "InferredType", expr: "N → N" } })}`,
        `JSON> ${line({ kind: "DisplayInfo", info: { kind: "Error", error: { message: "error: [X]\nnope" }, warnings: [] } })}`,
      ],
      FILE,
    );
    expect(responses).toHaveLength(3);
    expect(responses[0]?.checked).toEqual(["T"]);
    expect(responses[0]?.goals).toEqual([
      { id: 0, type: "N", range: { line: 7, column: 11, endLine: 7, endColumn: 12 } },
    ]);
    expect(responses[1]?.inferred).toBe("N → N");
    expect(responses[2]?.messages[0]).toMatchObject({ severity: "error", code: "X" });
  });

  test("a line that is no JSON is kept apart", () => {
    const [r] = parseResponses(["JSON> not json"], FILE);
    expect(r?.other).toEqual(["not json"]);
  });
});

describe("positions", () => {
  test("a code point outside the BMP is two UTF-16 units", () => {
    const text = "a𝔸b = c";
    // Agda's column of `b` is 3 (a, 𝔸, b); the editor's character is 3 as well, since 𝔸 is two units.
    expect(toPosition(text, 1, 3)).toEqual({ line: 0, character: 3 });
  });

  test("a column past the end of the line", () => {
    expect(toPosition("ab", 1, 5)).toEqual({ line: 0, character: 4 });
  });
});

describe("documents and commands", () => {
  test("a module goes to its path", () => {
    expect(documentPath("module A.B where\n").path).toBe("/home/playground/A/B.agda");
    expect(documentPath("-- module X\nmodule Foo where").module).toBe("Foo");
    expect(documentPath("{- module X where -}\nmodule Foo where").module).toBe("Foo");
  });

  test("a document without a header, or with an anonymous one, is Main", () => {
    expect(documentPath("data N : Set where\n").module).toBe("Main");
    expect(documentPath("module _ where\n").module).toBe("Main");
  });

  test("a string for Haskell escapes quotes and newlines", () => {
    expect(haskellString('a "b"\n→')).toBe('"a \\"b\\"\\n→"');
  });
});

describe("names", () => {
  test("the name under the cursor ends at brackets and spaces, not at symbols", () => {
    expect(nameAt("foo (n + m) = x", 5)).toBe("n");
    expect(nameAt("+-identityʳ zero = refl", 3)).toBe("+-identityʳ");
    expect(nameAt("Data.Nat.suc n", 10)).toBe("Data.Nat.suc");
    expect(nameAt("a  b", 2)).toBe("");
  });

  test("a document's names, without comments or numbers", () => {
    const names = namesIn("-- not this\nsuc : ℕ → ℕ\nf (suc n) = 12 + n -- nor this");
    expect(names).toContain("suc");
    expect(names).toContain("f");
    expect(names).not.toContain("12");
    expect(names).not.toContain("this");
  });
});

describe("a goal's names", () => {
  test("names, not symbols, sorts or numerals, with where each stands", () => {
    expect(nameSpans("(n : ℕ) → n + zero ≡ Data.Nat.suc n")).toEqual([
      { name: "n", from: 1, to: 2 },
      { name: "ℕ", from: 5, to: 6 },
      { name: "n", from: 10, to: 11 },
      { name: "+", from: 12, to: 13 },
      { name: "zero", from: 14, to: 18 },
      { name: "≡", from: 19, to: 20 },
      { name: "Data.Nat.suc", from: 21, to: 33 },
      { name: "n", from: 34, to: 35 },
    ]);
    expect(nameSpans("Set₁ → Set 0 → λ x → 3")).toEqual([{ name: "x", from: 17, to: 18 }]);
  });

  test("why a name is in scope", () => {
    const [r] = parseResponses(
      [
        `JSON> {"info":{"kind":"WhyInScope","message":"n is in scope as\\n  * a variable bound at ${FILE}:16.18-19","thing":"n"},"kind":"DisplayInfo"}`,
      ],
      FILE,
    );
    expect(r?.whyInScope).toContain("a variable bound at");
  });
});
