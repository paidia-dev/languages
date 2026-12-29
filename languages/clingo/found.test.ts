import type { Item } from "@paidia/protocol";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Found, type Report } from "./found.ts";
import { graph } from "./graph.ts";
import { argumentsOf, failure } from "./solve.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

type Answer = Extract<Report, { type: "answer" }>;
type End = Extract<Report, { type: "end" }>;

const answer = (number: number, more: Partial<Answer> = {}): Answer => ({
  type: "answer",
  ms: number * 10,
  step: 1,
  number,
  atoms: [`p(${number})`],
  ...more,
});
const costing = (...costs: number[]) =>
  costs.map((cost, i) => answer(i + 1, { costs: [String(cost)], priorities: ["0"] }));
const end = (more: Partial<End>): End => ({ type: "end", calls: 1, result: "sat", ...more });

/** What each output shows in the end, its texts and its first table apart. */
function shown(
  reports: Report[],
  { why, failed, program = "", statistics = "" }: Case = {},
): Record<"answers" | "optimization" | "statistics", { text: string; rows: unknown[][] }> {
  const items = new Map<string, Item[]>();
  const found = new Found(
    {
      emit: (part, more) => void items.set(part, [...(items.get(part) ?? []), ...more]),
    },
    program,
  );
  for (const report of reports) found.add(report);
  found.addStatistics(statistics);
  found.finish(why, failed);
  const of = (part: string) => {
    const all = items.get(part) ?? [];
    return {
      text: String(all.find(({ kind }) => kind === "text/plain")?.data).trimEnd(),
      rows: (all.find(({ id }) => id)?.data as { rows: unknown[][] } | undefined)?.rows ?? [],
    };
  };
  return { answers: of("answers"), optimization: of("optimization"), statistics: of("statistics") };
}

interface Case {
  why?: string;
  failed?: boolean;
  program?: string;
  statistics?: string;
}

const LATE = "stopped after 4 seconds";
const PLAIN = "Nothing was optimized: that needs a #minimize, #maximize or weak constraint.";

describe("what is said of the answer sets claims no more than clingo reported", () => {
  const cases: [name: string, reports: Report[], more: Case, answers: string, best: string][] = [
    [
      "none in what was searched, which a bound or an assumption may narrow",
      [end({ result: "unsat", complete: true })],
      {},
      "No answer set: the search is complete.",
      "No answer set: the search is complete.",
    ],
    [
      "none, as a limit of clingo's own ended the search (--solve-limit)",
      [end({ result: "unknown", limited: true })],
      {},
      "No answer set found: clingo does not say whether there is one.",
      "No answer set found: clingo does not say whether there is one.",
    ],
    [
      "none, as the search was interrupted",
      [end({ result: "unknown", interrupted: true, limited: true })],
      {},
      "No answer set found: the search was stopped.",
      "No answer set found: the search was stopped.",
    ],
    [
      "none, as nothing was solved (--text, --version)",
      [],
      {},
      "No answer set found: nothing was solved.",
      "No answer set found: nothing was solved.",
    ],
    [
      "none, as the worker was ended",
      [],
      { why: LATE },
      `No answer set found: ${LATE}.`,
      `No answer set found: ${LATE}.`,
    ],
    [
      "all",
      [answer(1), answer(2), end({ complete: true })],
      {},
      "2 answer sets: the search is complete.",
      PLAIN,
    ],
    [
      "one, as asked",
      [answer(1), end({ limited: true })],
      {},
      "1 answer set. There may be more: the argument 0 asks for all.",
      PLAIN,
    ],
    [
      "some of all, as a script ended the search",
      [answer(1), end({})],
      {},
      "1 answer set. There may be more.",
      PLAIN,
    ],
    [
      "some, as the search was interrupted",
      [answer(1), answer(2), end({ interrupted: true })],
      {},
      "2 answer sets found, and there may be more: the search was stopped.",
      PLAIN,
    ],
    [
      "several calls: the end is about the last one only",
      [answer(1), end({ calls: 2, result: "unsat", complete: true })],
      {},
      "1 answer set in 2 solve calls.",
      PLAIN,
    ],
    [
      "several calls, the last of which did not end",
      [...costing(1), answer(1, { step: 2, costs: ["3"] })],
      { why: LATE },
      `2 answer sets in 2 solve calls: ${LATE}.`,
      `The costs found in 2 solve calls: ${LATE}.`,
    ],
    [
      "several calls without an answer set",
      [end({ calls: 3, result: "unsat", complete: true })],
      {},
      "No answer set in 3 solve calls.",
      "No answer set in 3 solve calls.",
    ],
    [
      "several calls that optimize",
      [...costing(3, 1), end({ calls: 2, complete: true, optimum: true })],
      {},
      "2 answer sets in 2 solve calls.",
      "The costs found in 2 solve calls.",
    ],
    [
      "an optimum",
      [...costing(3, 1), end({ complete: true, optimum: true })],
      {},
      "The last answer set is optimal.",
      "The last cost is proven to be the best.",
    ],
    [
      "the best so far, as the search was interrupted",
      [...costing(3, 1), end({ interrupted: true })],
      {},
      "The last answer set is the best found, not proven optimal: the search was stopped.",
      "The last cost is the best found, not proven to be the best: the search was stopped.",
    ],
    [
      "the best so far, as the worker was ended",
      costing(3, 1),
      { why: LATE },
      `The last answer set is the best found, not proven optimal: ${LATE}.`,
      `The last cost is the best found, not proven to be the best: ${LATE}.`,
    ],
    [
      "the best of those asked for",
      [...costing(3), end({ limited: true })],
      {},
      "The last answer set is the best found, not proven optimal.",
      "The last cost is the best found, not proven to be the best.",
    ],
    [
      "without costs (--opt-mode=ignore)",
      [answer(1), end({ complete: true })],
      { program: "{ a }. #minimize { 1 : a }." },
      "1 answer set: the search is complete.",
      "Nothing was optimized: clingo reported no cost.",
    ],
    [
      "listed with their costs (--opt-mode=enum)",
      [
        ...costing(0, 2, 1, 3).map((one) => ({ ...one, listed: true })),
        end({ complete: true, optimum: true }),
      ],
      {},
      "4 answer sets: the search is complete.",
      "clingo listed answer sets with their costs; it did not look for the best one.",
    ],
    [
      "all optimal ones (--opt-mode=optN)",
      [
        ...costing(3, 1),
        answer(1, { costs: ["1"], optimal: true }),
        answer(2, { costs: ["1"], optimal: true }),
        end({ complete: true, optimum: true }),
      ],
      {},
      "The last 2 answer sets are optimal.",
      "The last cost is proven to be the best.",
    ],
    [
      "some optimal ones",
      [...costing(1), answer(1, { costs: ["1"], optimal: true }), end({ optimum: true })],
      {},
      "The last answer set is optimal, and there may be more.",
      "The last cost is proven to be the best.",
    ],
    [
      "consequences",
      [answer(1, { of: "brave" }), end({ complete: true })],
      {},
      "The last row has the brave consequences.",
      PLAIN,
    ],
    [
      "consequences, as the search was interrupted",
      [answer(1, { of: "cautious" }), end({ interrupted: true })],
      {},
      "The last row has the cautious consequences as far as they are known: the search was stopped.",
      PLAIN,
    ],
    [
      "a maximum",
      [...costing(-3), end({ complete: true, optimum: true })],
      { program: "#maximize { X : p(X) }." },
      "The last answer set is optimal.",
      "The last cost is proven to be the best. What #maximize adds counts as negative.",
    ],
    [
      "a negative weight without #maximize",
      [...costing(-3), end({ complete: true, optimum: true })],
      { program: ":~ p(X). [-X]" },
      "The last answer set is optimal.",
      "The last cost is proven to be the best.",
    ],
  ];
  test.each(cases)("%s", (_, reports, more, answers, best) => {
    const { answers: sets, optimization } = shown(reports, more);
    expect(sets.text).toBe(answers);
    expect(optimization.text).toBe(best);
  });
});

describe("a table with too much for it", () => {
  test("has the first answer sets, and says so", () => {
    const all = Array.from({ length: 1500 }, (_, i) => answer(i + 1));
    const { answers } = shown([...all, end({ complete: true })]);
    expect(answers.text).toBe(
      "1,500 answer sets: the search is complete. The table has the first 1,000 of 1,500.",
    );
    expect(answers.rows.at(-1)).toEqual([1000, "p(1000)"]);
  });

  test("keeps the best one, after many others", () => {
    const all = costing(...Array.from({ length: 1500 }, (_, i) => 1500 - i));
    const bound: Report = { type: "bound", ms: 0, step: 1, level: 0, bound: "1" };
    const { answers, optimization } = shown([...all, bound, end({ optimum: true })]);
    expect(answers.text).toBe(
      "The last answer set is optimal. The table has the first 999 and the last of 1,500.",
    );
    expect(answers.rows).toHaveLength(1000);
    expect(answers.rows.at(-1)).toEqual([1500, 1, "p(1500)"]);
    expect(optimization.text).toBe(
      "The last cost is proven to be the best. 501 more rows not shown.",
    );
    expect(optimization.rows.at(-1)).toEqual([15, 1500, 1, null]);
  });

  test("keeps the best one, after wide ones", () => {
    const wide = costing(5, 4, 3, 2, 1).map((one) => ({ ...one, atoms: ["x".repeat(900_000)] }));
    const { answers } = shown([...wide, end({ complete: true, optimum: true })]);
    expect(answers.text).toBe(
      "The last answer set is optimal. The table has the first 2 and the last of 5.",
    );
    expect(answers.rows.map(([number]) => number)).toEqual([1, 2, 5]);
  });

  test("a hundred thousand atoms take no time that grows with their square", () => {
    const atoms = Array.from({ length: 100_000 }, (_, i) => `p(${i})`);
    vi.useRealTimers();
    const began = performance.now();
    shown([answer(1, { atoms }), end({ complete: true })]);
    expect(performance.now() - began).toBeLessThan(5000);
  });
});

test("costs stand under their priority, bounds among them", () => {
  const { optimization } = shown([
    { type: "bound", ms: 5, step: 1, level: 0, bound: "2", priorities: ["2", "0"] },
    answer(1, { costs: ["2", "7"], priorities: ["2", "0"] }),
  ]);
  expect(optimization.rows).toEqual([
    [0.005, null, null, null, "at least 2 at priority 2"],
    [0.01, 1, 2, 7, null],
  ]);
});

describe("the statistics", () => {
  const TEXT = "Models : 1\n";
  test.each([
    ["clingo's", [answer(1), end({})], { statistics: TEXT }, "Models : 1"],
    [
      "after an error with nothing solved, all 0",
      [end({ result: "unknown" })],
      { statistics: TEXT, why: "clingo found an error", failed: true },
      "No statistics: clingo found an error.",
    ],
    [
      "of a run that printed none (-V0, --outf=2)",
      [answer(1), end({})],
      {},
      "No statistics: clingo gives none with these arguments.",
    ],
    ["of nothing", [], {}, "No statistics: clingo solved nothing."],
  ] as [string, Report[], Case, string][])("%s", (_, reports, more, text) => {
    expect(shown(reports, more).statistics.text).toBe(text);
  });
});

test("the last answer set is printed when clingo stopped printing and did not end", () => {
  const found = new Found({ emit: () => {} }, "");
  for (const report of costing(3, 1)) found.add(report);
  const sentence = `The last answer set is the best found, not proven optimal: ${LATE}.\n`;
  expect(found.late(LATE)).toBe(sentence);
  found.add({ type: "cut", printed: 1 });
  expect(found.late(LATE)).toBe(`Answer: 2\np(2)\n${sentence}`);
});

test("the input is a second file, once, and the limit is the reader's", () => {
  const input = { text: "", firstLine: 0, stdin: "a.\n", argv: ["0"] };
  expect(argumentsOf(input)).toEqual(["program.lp", "-", "--time-limit=60", "0"]);
  expect(argumentsOf({ ...input, argv: ["-", "--time-limit=1"] })).toEqual([
    "program.lp",
    "-",
    "--time-limit=1",
  ]);
  expect(argumentsOf({ ...input, stdin: " \n" })).toEqual(["program.lp", "--time-limit=60", "0"]);
});

test("a status is a failure by what it says and by whether clingo came to its end", () => {
  // Interrupted, satisfiable, both of a search that ended; then a wrong option, a script's own.
  expect([1, 10, 11, 20, 30].map((status) => failure(status, true))).not.toContain(true);
  expect([33, 65, 128].map((status) => failure(status, true))).not.toContain(false);
  expect([0, 1, 3].map((status) => failure(status, false))).toEqual([false, true, true]);
});

describe("the graph of an answer set", () => {
  const drawn = (...atoms: string[]) => graph(atoms)?.data;

  test("has the atoms of clingraph, and a plain edge(X,Y) once where it is there both ways", () => {
    expect(
      drawn(
        "node(a)",
        'node("Bad \\"Ems\\"",g)',
        "edge((a,b),g)",
        "edge(c,b)",
        "edge(b,c)",
        "edge((0,0),(0,1))",
        "other(a,b)",
        'attr(node,a,label,"A\\nlast")',
        "attr(node,b,color,red)",
        "attr(node,b,fillcolor,red)",
        "attr(node,b,style,filled)",
        "attr(edge,(a,b),label,7)",
        "attr(edge,(b,c),penwidth,2)",
      ),
    ).toEqual({
      layout: "layered",
      directed: false,
      nodes: [
        { id: "a", label: "A\nlast" },
        { id: '"Bad \\"Ems\\""', label: 'Bad "Ems"' },
        { id: "b", label: "b (red)", strong: true },
        { id: "c", label: "c" },
        { id: "(0,0)", label: "(0,0)" },
        { id: "(0,1)", label: "(0,1)" },
      ],
      edges: [
        { from: "a", to: "b", label: "7" },
        { from: "c", to: "b", strong: true },
        { from: "(0,0)", to: "(0,1)" },
      ],
    });
  });

  test("has arrows where the program asks for them, and nothing stands out where all would", () => {
    const all = ["edge(a,b)", "edge(b,a)", "attr(node,a,style,bold)", "attr(node,b,style,bold)"];
    expect(drawn(...all, "attr(graph_edges,default,dir,forward)")).toEqual({
      layout: "layered",
      nodes: [
        { id: "a", label: "a" },
        { id: "b", label: "b" },
      ],
      edges: [
        { from: "a", to: "b" },
        { from: "b", to: "a" },
      ],
    });
  });

  test("is a step for each answer set, opens at the best, and is a sentence where there is none", () => {
    const graphs = (reports: Report[]) => {
      let last: Item | undefined;
      const emit = (part: string, items: Item[]) => {
        if (part === "graph") last = items.at(-1);
      };
      const found = new Found({ emit }, "");
      for (const report of reports) found.add(report);
      found.finish();
      return last?.data as string | { start?: number; more?: boolean; steps: { title: string }[] };
    };
    const [first, best] = costing(3, 2).map((one) => ({ ...one, atoms: ["edge(a,b)"] }));
    expect(graphs([first as Answer, best as Answer, end({ optimum: true })])).toMatchObject({
      start: 1,
      steps: [{ title: "Answer 1 (cost 3)" }, { title: "Answer 2 (cost 2)" }],
    });
    expect(graphs([answer(1), end({})])).toMatch(/^No graph: /);
    expect(graphs([end({ result: "unsat", complete: true })])).toMatch(/^No answer set/);
  });
});
