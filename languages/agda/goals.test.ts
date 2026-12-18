import { checkItem, MAX_TAGS } from "@paidia/protocol";
import kinds from "@paidia/protocol/schemas/kinds.v1.json" with { type: "json" };
import { describe, expect, test } from "vitest";
import { GOALS_KIND, goalData, LIMITS, namesFor, tagName } from "./goals.ts";

describe("goals", () => {
  test("the limits are the goals kind's", () => {
    const goals = kinds.properties[GOALS_KIND].properties.goals;
    const hypotheses = goals.items.properties.hypotheses;
    const names = hypotheses.items.properties.names;
    expect(LIMITS).toEqual({
      goals: goals.maxItems,
      hypotheses: hypotheses.maxItems,
      names: names.maxItems,
      name: names.items.maxLength,
    });
    expect(hypotheses.items.properties.type.properties.tags.maxItems).toBe(MAX_TAGS);
  });

  test("within the kind's limits whatever Agda prints: 1001 names in scope, 5001 tags", () => {
    const words = Array.from({ length: 5001 }, (_, i) => `x${i}`).join(" ");
    const entries = Array.from({ length: 1001 }, (_, i) => ({
      name: `h${i}`,
      type: i === 0 ? words : "ℕ",
      inScope: true,
    }));
    const { data, left } = goalData("ℕ", { id: 0, type: "ℕ", entries });
    expect(typeof checkItem({ id: "goal-0", kind: GOALS_KIND, data })).not.toBe("string");
    const [goal] = data.goals as { hypotheses: unknown[] }[];
    expect(goal?.hypotheses).toHaveLength(1000);
    expect(left).toBe("1 more name in scope\n");
  });

  test("a tag's name is asked as itself and as the operators it may be a part of", () => {
    expect(tagName("3:¬")).toBe("¬");
    expect(tagName("goal-0")).toBeUndefined();
    expect(namesFor("!")).toEqual(["!", "_!_", "!_", "_!"]);
    expect(namesFor("_+_")).toEqual(["_+_"]);
  });
});
