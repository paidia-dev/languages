import { MAX_GOAL_NAME_LENGTH, MAX_GOALS, MAX_HYPOTHESIS_NAMES, MAX_TAGS } from "@paidia/protocol";
import { describe, expect, it } from "vitest";
import {
  type Code,
  detail,
  fenced,
  flatten,
  GOALS_KIND,
  goalsItem,
  goalsItems,
  parseGoalsId,
  plainGoals,
  rpcRefs,
} from "./goals.ts";

const tag = (p: string, body: Code): Code => ({ tag: [{ info: { p }, subexprPos: "/" }, body] });
// `k + 0 = k`, as Lean sends it: the whole, each side, and each leaf tagged.
const equation: Code = tag("1", {
  append: [
    tag("2", { append: [tag("3", { text: "k" }), { text: " + " }, tag("4", { text: "0" })] }),
    { text: " = " },
    tag("5", { text: "k" }),
  ],
});

describe("flatten", () => {
  it("gives the text and every tagged span, outer first", () => {
    const { text, spans } = flatten(equation);
    expect(text).toBe("k + 0 = k");
    expect(spans.map((s) => [s.from, s.to, (s.info as { p: string }).p])).toEqual([
      [0, 9, "1"],
      [0, 5, "2"],
      [0, 1, "3"],
      [4, 5, "4"],
      [8, 9, "5"],
    ]);
  });

  it("drops empty spans and ignores what is not tagged text", () => {
    expect(flatten(tag("1", { text: "" }))).toEqual({ text: "", spans: [] });
    expect(flatten({ nonsense: 1 })).toEqual({ text: "", spans: [] });
    expect(flatten(null)).toEqual({ text: "", spans: [] });
  });
});

describe("goalsItem", () => {
  const goal = {
    hyps: [
      { names: ["k"], type: tag("0", { text: "Nat" }) },
      { names: ["ih"], type: equation },
    ],
    type: equation,
  };

  it("tags each subexpression, numbered across the item, with Lean's reference", () => {
    const built = goalsItem("goals@3:17", [goal]);
    const [item] = built.items;
    expect(item?.kind).toBe(GOALS_KIND);
    const data = item?.data as {
      goals: {
        hypotheses: { names: string[]; type: { text: string; tags?: { id: string }[] } }[];
        conclusion: { tags?: { id: string }[] };
      }[];
    };
    expect(data.goals[0]?.hypotheses.map((h) => h.names)).toEqual([["k"], ["ih"]]);
    expect(data.goals[0]?.hypotheses[0]?.type.tags?.map((t) => t.id)).toEqual(["0.0"]);
    expect(data.goals[0]?.conclusion.tags?.map((t) => t.id)).toEqual([
      "0.6",
      "0.7",
      "0.8",
      "0.9",
      "0.10",
    ]);
    expect(built.refs.get("0.8")).toEqual({ p: "3" });
  });

  it("gives a local definition's value with its name", () => {
    const [item] = goalsItem("goals@0:0", [
      {
        hyps: [{ names: ["x"], type: { text: "Nat" }, val: { text: "1" } }],
        type: { text: "x = 1" },
      },
    ]).items;
    expect(
      ((item ?? { data: null }).data as { goals: { hypotheses: { names: string[] }[] }[] }).goals[0]
        ?.hypotheses[0]?.names,
    ).toEqual(["x := 1"]);
  });

  it("names a goal as Lean prints it, and one without a name not at all", () => {
    const named = (userName?: string) => ({
      hyps: [],
      type: { text: "P" },
      ...(userName === undefined ? {} : { userName }),
    });
    const [item] = goalsItem("goals@0:0", [
      named("succ.inl"),
      named(),
      named("x".repeat(MAX_GOAL_NAME_LENGTH)),
    ]).items;
    const { goals } = (item ?? { data: null }).data as { goals: { name?: string }[] };
    expect(goals.slice(0, 2)).toEqual([
      { name: "case succ.inl", hypotheses: [], conclusion: { text: "P" } },
      { hypotheses: [], conclusion: { text: "P" } },
    ]);
    expect(goals[2]?.name).toHaveLength(MAX_GOAL_NAME_LENGTH);
  });

  it("stays within the kind's limits", () => {
    const many = Array.from({ length: MAX_GOALS + 2 }, () => ({
      hyps: Array.from({ length: 2 }, () => ({
        names: Array.from({ length: MAX_HYPOTHESIS_NAMES + 1 }, (_, i) => `h${i}`),
        type: { text: "P" },
      })),
      type: { text: "Q" },
    }));
    const { items } = goalsItem("goals@0:0", many);
    const data = items[0]?.data as { goals: { hypotheses: { names: string[] }[] }[] };
    expect(data.goals).toHaveLength(MAX_GOALS);
    expect(data.goals[0]?.hypotheses[0]?.names).toHaveLength(MAX_HYPOTHESIS_NAMES);
    expect(items[1]).toEqual({ kind: "text/plain", data: "2 more goals\n" });
    const wide = {
      hyps: [],
      type: {
        append: Array.from({ length: MAX_TAGS + 5 }, (_, i) => tag(String(i), { text: "x" })),
      },
    };
    const tagged = goalsItem("goals@0:0", [wide]);
    expect(tagged.refs.size).toBe(MAX_TAGS);
  });
});

describe("goalsItems", () => {
  const at = { line: 2, character: 4 };

  it("says when a proof is done, and when nothing is open", () => {
    expect(goalsItems({ goals: [] }, null, at).items).toEqual([
      { kind: "text/plain", data: "No goals\n" },
    ]);
    expect(goalsItems(null, null, at).items).toEqual([
      { kind: "text/plain", data: "No proof is open here.\n" },
    ]);
  });

  it("gives the expected type of a term as an item of its own, its tags' references by item", () => {
    const { items, refs } = goalsItems(null, { hyps: [], type: tag("7", { text: "Nat" }) }, at);
    expect(items.map((i) => i.id ?? i.data)).toEqual(["Expected type\n", "expected@2:4"]);
    expect(refs.get("expected@2:4")?.get("0.0")).toEqual({ p: "7" });
  });
});

describe("rpcRefs", () => {
  it("finds every reference of Lean's session in an answer, and nothing else", () => {
    const answer = { goals: [{ ctx: { p: "1" }, type: equation, userName: "p", names: ["p"] }] };
    expect(rpcRefs(answer).map((r) => (r as { p: string }).p)).toEqual([
      "1",
      "1",
      "2",
      "3",
      "4",
      "5",
    ]);
    expect(rpcRefs({ p: 1 })).toEqual([]);
    expect(rpcRefs(null)).toEqual([]);
  });
});

describe("ids, plain goals and details", () => {
  it("reads only the ids it makes", () => {
    expect(parseGoalsId("goals@3:17")).toEqual({
      which: "goals",
      position: { line: 3, character: 17 },
    });
    expect(parseGoalsId("expected@0:1")?.which).toBe("expected");
    expect(parseGoalsId("goals@x")).toBeUndefined();
  });

  it("prints Lean's plain goals", () => {
    expect(plainGoals({ goals: ["⊢ True"] }, { goal: "⊢ Nat" })).toEqual([
      { kind: "text/plain", data: "⊢ True\n\nExpected type\n⊢ Nat\n" },
    ]);
    expect(plainGoals(null, null)[0]?.data).toBe("No proof is open here.\n");
  });

  it("gives an expression, its type and its docstring", () => {
    expect(
      detail({ exprExplicit: { text: "Nat" }, type: { text: "Type" }, doc: "The naturals. " }),
    ).toBe("```lean\nNat : Type\n```\n\nThe naturals.");
    expect(detail(null)).toBe("");
    expect(fenced("a ``` b")).toBe("````lean\na ``` b\n````");
  });
});
