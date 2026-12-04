import { describe, expect, test } from "vitest";
import { type Diagnostic, renderGoals, renderRun } from "./render.ts";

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

  test("hidden text shifts lines; its output is dropped and its problems moved", () => {
    const run = renderRun(
      [
        { range: at(0), severity: 3, message: "from the prelude" },
        { range: at(0), severity: 1, message: "in the prelude" },
        { range: at(3), severity: 3, message: "in the document" },
        { range: at(4), severity: 1, message: "in the document, too" },
        { range: at(9), severity: 1, message: "in the tests" },
      ],
      2,
      4,
    );
    expect(run.items[0]?.data).toBe("in the document\n");
    const problems = run.items[1]?.data as { range: ReturnType<typeof at>; message: string }[];
    expect(problems.map((p) => [p.message, p.range.start.line])).toEqual([
      ["in the prelude", 0],
      ["in the document, too", 2],
      ["in the tests", 3],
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

  test("no proof, no goals, and a failure", () => {
    expect(renderGoals({ result: {} }).items[0]?.data).toContain("No proof is open");
    expect(renderGoals({ result: { goals: { goals: [] } } }).items[0]?.data).toContain("No goals.");
    expect(() => renderGoals({ error: { message: "bad" } })).toThrow("bad");
  });
});
