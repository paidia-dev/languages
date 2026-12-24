import { checkItem, MAX_GOAL_NAME_LENGTH } from "@paidia/protocol";
import { describe, expect, test } from "vitest";
import {
  definitionIn,
  type Diagnostic,
  flatten,
  goalName,
  goalsItems,
  hypothesisNamed,
  type Pp,
  parseGoalsId,
  parseTagId,
  renderGoals,
  renderRun,
} from "./render.ts";

const at = (line: number, character = 0, to = character + 1) => ({
  start: { line, character },
  end: { line, character: to },
});

describe("run", () => {
  const list: Diagnostic[] = [
    { range: at(3), severity: 3, message: "     = 2\n     : nat" },
    { range: at(0), severity: 4, message: "x is defined" },
    { range: at(5), severity: 1, message: "Unable to unify" },
    { range: at(1), severity: 3, message: "foo\n     : nat\n" },
    { range: at(4), severity: 2, message: "deprecated" },
  ];

  test("information is printed in document order, hints are not", () => {
    const { items } = renderRun(list);
    expect(items.filter((i) => i.kind === "text/plain").map((i) => i.data)).toEqual([
      "foo\n     : nat\n",
      "     = 2\n     : nat\n",
    ]);
  });

  test("warnings and errors are diagnostics, and an error fails the run", () => {
    const run = renderRun(list);
    expect(run.status).toBe("error");
    const problems = run.items.find((i) => i.kind.endsWith("diagnostics+json"));
    expect(problems?.data).toEqual([
      { range: at(4), severity: 2, message: "deprecated", source: "rocq" },
      { range: at(5), severity: 1, message: "Unable to unify", source: "rocq" },
    ]);
  });

  test("a warning alone is not an error", () => {
    expect(renderRun([{ range: at(0), severity: 2, message: "w" }]).status).toBe("ok");
    expect(renderRun([]).items).toEqual([]);
  });

  test("output of the page's lines is dropped, and a problem of the tests is at the end", () => {
    const run = renderRun(
      [
        { range: at(0), severity: 3, message: "from the prelude" },
        { range: at(0), severity: 1, message: "in the prelude" },
        { range: at(3), severity: 3, message: "in the document" },
        { range: at(4), severity: 1, message: "in the document, too" },
        { range: at(9), severity: 1, message: "in the tests" },
      ],
      2,
      5,
    );
    expect(run.items[0]?.data).toBe("in the document\n");
    const problems = run.items[1]?.data as { range: ReturnType<typeof at>; message: string }[];
    expect(problems.map((p) => [p.message, p.range.start.line])).toEqual([
      ["in the prelude", 0],
      ["in the document, too", 4],
      ["in the tests", 4],
    ]);
  });
});

describe("goals", () => {
  test("a goal with its hypotheses, and the rest as statements", () => {
    const { items } = renderGoals({
      result: {
        goals: {
          goals: [
            {
              hyps: [
                { names: ["n", "m"], ty: "nat" },
                { names: ["k"], def: "1", ty: "nat" },
              ],
              ty: "n = m",
            },
            { hyps: [], ty: "True" },
          ],
        },
        messages: ["a message"],
      },
    });
    expect(items[0]?.data).toBe(
      "2 goals\n\nn, m : nat\nk := 1 : nat\n============================\nn = m\n\ngoal 2 is:\nTrue\n\na message\n",
    );
  });

  test("a long message below the goals is cut", () => {
    const reply = { result: { goals: { goals: [] }, messages: ["nat : Set\n".repeat(50_000)] } };
    const text = (renderGoals(reply).items[0] as { data: string }).data;
    expect(text).toMatch(/nat : Set\n\[\d+ more characters not shown\]\n$/);
    expect(text.length).toBeLessThan(70_000);
  });

  test("a failure of `psatz` says that its solver is not here, or took too long", () => {
    const missing =
      "Tactic failure: Skipping the rest of this tactic: the complexity of the goal requires the " +
      'use of an external tool called CSDP. \n\nHowever, the "csdp" binary is not present …';
    const ended =
      'Anomaly\n"Uncaught exception Failure("command \\"csdpcert\\" exited 124")."\nPlease report …';
    for (const [error, said] of [
      [missing, "psatz needs the solver CSDP, which is not here."],
      [ended, "psatz found no proof in the time that its solver has."],
    ])
      expect(renderGoals({ result: { error } }).items[0]?.data).toBe(
        `No proof is open here.\n\nError: ${said}\n`,
      );
  });

  test("no proof, and no goals", () => {
    expect(renderGoals({ result: {} }).items[0]?.data).toContain("No proof is open");
    expect(renderGoals({ result: { goals: { goals: [] } } }).items[0]?.data).toContain("No goals.");
  });

  test("as the goals kind, each name of a term a tag that says its goal and name", () => {
    const name = (n: string): Pp => ["Pp_tag", "constr.variable", ["Pp_string", n]];
    // `k + 0 = k`, as Rocq's printer gives it: a notation's spaces inside its tag.
    const sum: Pp = [
      "Pp_box",
      ["Pp_hovbox", 0],
      [
        "Pp_glue",
        [
          name("k"),
          ["Pp_tag", "constr.notation", ["Pp_string", " +"]],
          ["Pp_print_break", 1, 0],
          ["Pp_string", "0 ="],
          ["Pp_print_break", 1, 0],
          name("k"),
        ],
      ],
    ];
    const at = { line: 4, character: 10 };
    const { items } = goalsItems(
      {
        result: {
          goals: {
            goals: [
              { hyps: [{ names: ["k"], def: ["Pp_string", "1"], ty: name("nat") }], ty: sum },
            ],
            shelf: [{ hyps: [], ty: name("x") }],
          },
        },
      },
      at,
    );
    expect(items).toEqual([
      {
        id: "goals@4:10",
        kind: "application/vnd.playground.goals+json",
        data: {
          goals: [
            {
              hypotheses: [
                {
                  names: ["k := 1"],
                  type: { text: "nat", tags: [{ id: "0.0:nat", from: 0, to: 3 }] },
                },
              ],
              conclusion: {
                text: "k + 0 = k",
                tags: [
                  { id: "0.1:k", from: 0, to: 1 },
                  { id: "0.2:k", from: 8, to: 9 },
                ],
              },
            },
          ],
        },
      },
      { kind: "text/plain", data: "1 shelved\n" },
    ]);
    expect(parseGoalsId("goals@4:10")).toEqual(at);
    expect(parseTagId("0.2:Nat.add")).toEqual({ goal: 0, name: "Nat.add" });
    expect(parseTagId("x")).toBeUndefined();
    expect(goalsItems({ result: {} }, at).items[0]?.data).toBe("No proof is open here.\n");
  });

  test("a goal the proof named has its name, as Rocq prints it", () => {
    const goal = (name: unknown) => ({ info: { evar: ["Ser_Evar", 7], name }, hyps: [], ty: "P" });
    const { items } = goalsItems(
      { result: { goals: { goals: [goal(["Id", "base"]), goal(null)] } } },
      { line: 0, character: 0 },
    );
    expect(items[0]?.data).toEqual({
      goals: [
        { name: "?base", hypotheses: [], conclusion: { text: "P" } },
        { hypotheses: [], conclusion: { text: "P" } },
      ],
    });
    expect(goalName(["Id", "x".repeat(300)])).toHaveLength(MAX_GOAL_NAME_LENGTH);
    // Rocq 9.3 prints this one `?S.false.nil`.
    const path = (...outer: string[]) => ["DirPath", outer.map((id) => ["Id", id])];
    expect(goalName({ dirpath: path("false", "S"), basename: ["Id", "nil"] })).toBe("?S.false.nil");
    expect(goalName({ dirpath: path(), basename: ["Id", "base"] })).toBe("?base");
    expect(goalName({ dirpath: path(), basename: null })).toBeUndefined();
  });

  test("a hypothesis by its goal and name", () => {
    const reply = {
      result: { goals: { goals: [{ hyps: [{ names: ["n", "m"], ty: "nat" }], ty: "True" }] } },
    };
    expect(hypothesisNamed(reply, 0, "m")).toBe("n, m : nat");
    expect(hypothesisNamed(reply, 0, "nat")).toBeUndefined();
    expect(hypothesisNamed(reply, 1, "m")).toBeUndefined();
  });

  test("within the kind's limits whatever Rocq prints: 201 goals, 1001 hypotheses, 65 names, 5001 tags", () => {
    const name = (n: string): Pp => ["Pp_tag", "constr.reference", ["Pp_string", n]];
    const many: Pp = [
      "Pp_glue",
      Array.from({ length: 5001 }, (_, i): Pp => ["Pp_glue", [name(`x${i}`), ["Pp_string", " "]]]),
    ];
    const hyps = Array.from({ length: 1001 }, (_, i) => ({ names: [`h${i}`], ty: name("nat") }));
    hyps[0] = { names: Array.from({ length: 65 }, (_, i) => `n${i}`), ty: many };
    const goals = Array.from({ length: 201 }, () => ({
      hyps: [] as typeof hyps,
      ty: name("True"),
    }));
    goals[0] = { hyps, ty: name("True") };
    const { items } = goalsItems({ result: { goals: { goals } } }, { line: 0, character: 0 });
    const [goal, said] = items;
    expect(typeof checkItem(goal)).not.toBe("string");
    const data = goal?.data as { goals: { hypotheses: { names: string[] }[] }[] };
    expect(data.goals).toHaveLength(200);
    expect(data.goals[0]?.hypotheses).toHaveLength(1000);
    expect(data.goals[0]?.hypotheses[0]?.names.at(-1)).toBe("n63, n64");
    expect(said?.data).toBe("1 more goal\n\ngoal 1: 1 more hypothesis\n");
  });

  test("a sized string prints its string", () => {
    expect(
      flatten([
        "Pp_glue",
        [
          ["Pp_sized_string", 1, "∀"],
          ["Pp_string", " x"],
        ],
      ]).text,
    ).toBe("∀ x");
  });

  test("a comment prints its strings", () => {
    expect(
      flatten([
        "Pp_glue",
        [
          ["Pp_string", "a "],
          ["Pp_comment", ["(* b", " c *)"]],
        ],
      ]).text,
    ).toBe("a (* b c *)");
  });

  test("a definition only where the document defines the name", () => {
    const copy = "playground:///rocq/run3.v";
    const at = { start: { line: 2, character: 0 }, end: { line: 2, character: 9 } };
    expect(definitionIn({ result: { uri: copy, range: at } }, copy, 5)).toEqual(at);
    expect(
      definitionIn({ result: [{ targetUri: copy, targetSelectionRange: at }] }, copy, 5),
    ).toEqual(at);
    // A library's file, on a line that would lie in the document; the `About` line itself.
    expect(definitionIn({ result: { uri: "file:///lib/Datatypes.v", range: at } }, copy, 5)).toBe(
      undefined,
    );
    expect(definitionIn({ result: { uri: copy, range: at } }, copy, 2)).toBeUndefined();
    expect(definitionIn({ result: null }, copy, 5)).toBeUndefined();
  });
});
