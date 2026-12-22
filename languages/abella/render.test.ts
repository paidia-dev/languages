import { MAX_GOALS, validateItems } from "@paidia/protocol";
import { describe, expect, it } from "vitest";
import type { Goal, Proof } from "./engine.ts";
import {
  goalsId,
  goalsItems,
  heard,
  inGoal,
  lineName,
  MAX_MESSAGES,
  parseGoalsId,
  parseTagId,
  printedText,
} from "./render.ts";

const goal: Goal = {
  name: "2.1",
  bullet: null,
  variables: [[["L", "K"], "list o"]],
  instances: [],
  hypotheses: [[["H1"], "forall X, member X L -> name X"]],
  conclusion: "name L",
};
const proof = (change: Partial<Proof> = {}): Proof => ({
  theorem: "t",
  focused: true,
  goals: [goal],
  hidden: 0,
  bullet: null,
  ...change,
});
const at = { line: 3, character: 7 };

describe("goalsItems", () => {
  it("shows the variables by type, the hypotheses and the conclusion, each name a tag", () => {
    const [item] = goalsItems(proof(), at);
    expect(item).toMatchObject({
      id: "goals@3:7",
      data: {
        goals: [
          {
            name: "Subgoal 2.1",
            hypotheses: [
              { names: ["L", "K"], type: { text: "list o" } },
              { names: ["H1"], type: { text: "forall X, member X L -> name X" } },
            ],
            conclusion: { text: "name L" },
          },
        ],
      },
    });
  });

  it("tags no name that the formula binds", () => {
    const [item] = goalsItems(proof(), at);
    const { goals } = (item?.data ?? { goals: [] }) as {
      goals: { hypotheses: { type: { text: string; tags?: { from: number; to: number }[] } }[] }[];
    };
    const { text, tags } = goals[0]?.hypotheses[1]?.type ?? { text: "" };
    expect(tags?.map((t) => text.slice(t.from, t.to))).toEqual(["member", "L", "name"]);
  });

  it("says what is left out, and which bullet comes next", () => {
    const many = proof({ goals: Array(MAX_GOALS + 1).fill(goal), hidden: 2 });
    const items = goalsItems(many, at);
    expect(validateItems(items).ok).toBe(true);
    expect(items[1]?.data).toBe("3 more subgoals not shown.\n");
    expect(goalsItems(proof({ focused: false, bullet: "+" }), at)[1]?.data).toBe(
      "This part is proved. The bullet + takes the next subgoal.\n",
    );
  });
});

it("reads back the ids it makes", () => {
  expect(parseGoalsId(goalsId(at))).toEqual(at);
  expect(parseGoalsId("other")).toBeUndefined();
  expect(parseTagId("1.12:a:b")).toEqual({ goal: 1, name: "a:b" });
});

it("says of a name what its own goal says", () => {
  expect(inGoal(goal, "K")).toBe("K : list o");
  expect(inGoal(goal, "H1")).toBe("H1 : forall X, member X L -> name X");
  expect(inGoal(goal, "name")).toBeUndefined();
});

describe("heard", () => {
  it("tells warnings from what is printed, and leaves out errors and progress", () => {
    expect(
      heard([
        ["info", 'Reading specification "./eval".'],
        ["info", "Warning: Definition might not be stratified\n"],
        ["info", "Found solution:\nX = z\n"],
        ["info", "No more solutions."],
        ["error", "Error: Search failed"],
      ]),
    ).toEqual({
      printed: ["Found solution:\nX = z\n", "No more solutions."],
      warnings: ["Definition might not be stratified"],
    });
  });
});

it("counts the messages it does not show", () => {
  expect(printedText(["a\n", "b"])).toBe("a\n\nb\n");
  const text = printedText(Array(MAX_MESSAGES + 2).fill("x"));
  expect(text.endsWith("x\n2 more messages are not shown.\n")).toBe(true);
});

it("names a line as the reader counts it", () => {
  expect(lineName(4, 0)).toBe("line 5");
  expect(lineName(4, 3)).toBe("line 2");
  expect(lineName(2, 3)).toBe("the hidden lines before the code");
});
