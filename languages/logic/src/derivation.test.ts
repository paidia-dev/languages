import { describe, expect, test } from "vitest";
import { inferencesOf, treeOf } from "./derivation.ts";

const description = [
  "1. a ∧ b ⊢ b, open.",
  "2. a, b ⊢ a, by ax.",
  "3. a ∧ b ⊢ b ∧ a, by ∧R from 1 and 2.",
  "4. ⊢ (a ∧ b) → (b ∧ a), by →R from 3.",
].join("\n");

describe("a derivation read from a drawing's description", () => {
  test("each line is an inference with its rule and premises, an open goal has none", () => {
    expect(inferencesOf(description)).toEqual([
      { number: 1, text: "a ∧ b ⊢ b", rule: undefined, premises: [], open: true },
      { number: 2, text: "a, b ⊢ a", rule: "ax", premises: [], open: false },
      { number: 3, text: "a ∧ b ⊢ b ∧ a", rule: "∧R", premises: [1, 2], open: false },
      { number: 4, text: "⊢ (a ∧ b) → (b ∧ a)", rule: "→R", premises: [3], open: false },
    ]);
  });

  test("the last inference is the root, the premises its children", () => {
    const root = treeOf(inferencesOf(description));
    expect(root?.label).toBe("⊢ (a ∧ b) → (b ∧ a)    →R");
    const conclusion = root?.children?.[0];
    expect(conclusion?.children?.map((c) => c.kind)).toEqual(["open", "leaf"]);
  });

  test("a text with commas and a hypothesis line, as natural deduction writes it", () => {
    const [h, i] = inferencesOf("1. [a]¹, by hypothesis.\n2. b → a, by →I from 1.");
    expect(h).toMatchObject({ text: "[a]¹", rule: "hypothesis" });
    expect(i).toMatchObject({ rule: "→I", premises: [1] });
  });

  test("lines that are not inferences are skipped, and no inference is no tree", () => {
    expect(inferencesOf("A Kripke model of 3 worlds.\nWorld 0 forces p.")).toEqual([]);
    expect(treeOf([])).toBeUndefined();
  });
});
