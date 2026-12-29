import type { Item } from "@paidia/protocol";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Found } from "./found.ts";
import { argumentsOf, limitOf, notTheModel, solve } from "./solve.ts";
import { MAX_FLAT, type Message, type Status } from "./stream.ts";
import { ThreadWorker } from "../worker.fixture.ts";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "setInterval", "clearTimeout"] }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const model = (method: string): Message => ({
  type: "statistics",
  statistics: { flatTime: 0.1, method },
});
const SATISFY = model("satisfy");
const MAXIMIZE = model("maximize");
const solution = (value: number): Message => ({
  type: "solution",
  output: { dzn: `x = ${value};\n_objective = ${value};\n` },
  time: value * 10,
});
const status = (name: Status): Message => ({ type: "status", status: name });
const LIMIT = 4000;
const SOON: Message = { type: "end", time: 100 };
const OVER: Message = { type: "end", time: LIMIT };

interface Case {
  argv?: string[];
  why?: string;
  heard?: string;
}

/** What each output shows in the end, its texts and its first table apart. */
function shown(messages: Message[], { argv = [], why, heard = "" }: Case = {}) {
  const items = new Map<string, Item[]>();
  const found = new Found(
    {
      emit: (part, more) => void items.set(part, [...(items.get(part) ?? []), ...more]),
    },
    argv,
    LIMIT,
  );
  found.hear(heard);
  for (const message of messages) found.add(message);
  const early = found.early();
  found.finish(why);
  const of = (part: string) => {
    const all = items.get(part) ?? [];
    return {
      text: String(all.find(({ kind }) => kind === "text/plain")?.data).trimEnd(),
      rows: (all.find(({ id }) => id)?.data as { rows: unknown[][] } | undefined)?.rows ?? [],
      code: (all.find(({ kind }) => kind.includes("code"))?.data as { text: string })?.text,
    };
  };
  return {
    early,
    drawing: items.get("drawing") ?? [],
    solution: of("solution"),
    optimization: of("optimization"),
    flatzinc: of("flatzinc"),
  };
}

const PLAIN = "Nothing to optimize: the model asks for any solution (solve satisfy).";
const STOPPED = "stopped after 4 seconds";

describe("what is said of the solutions claims no more than the solver reported", () => {
  // `early`: whether the first output says it too, as the command has no word for it.
  const cases: [string, Message[], Case, solutions: string, best: string, early: boolean][] = [
    [
      "an optimum",
      [MAXIMIZE, solution(1), solution(2), status("OPTIMAL_SOLUTION"), OVER],
      {},
      "The last solution is optimal.",
      "The last objective is proven to be the best.",
      false,
    ],
    [
      "near enough to an optimum, as the arguments allow",
      [MAXIMIZE, solution(1), status("OPTIMAL_SOLUTION"), SOON],
      { argv: ["--solver", "cbc", "--relGap", "0.5"] },
      "The last solution is optimal within the gap that the arguments allow.",
      "The last objective is the best within the gap that the arguments allow.",
      false,
    ],
    [
      "the best so far, as the time was over",
      [MAXIMIZE, solution(1), OVER],
      {},
      `The last solution is the best found, not proven optimal: ${STOPPED}.`,
      `The last objective is the best found, not proven to be the best: ${STOPPED}.`,
      true,
    ],
    [
      "the best so far, for a reason of the solver's",
      [MAXIMIZE, solution(1), SOON],
      {},
      "The last solution is the best found, not proven optimal.",
      "The last objective is the best found, not proven to be the best.",
      true,
    ],
    [
      "the best so far, as the worker was ended",
      [MAXIMIZE, solution(1)],
      { why: "the run was stopped" },
      "The last solution is the best found, not proven optimal: the run was stopped.",
      "The last objective is the best found, not proven to be the best: the run was stopped.",
      true,
    ],
    [
      "one, as asked",
      [SATISFY, solution(1), SOON],
      {},
      "1 solution. There may be more: the argument -a asks for all.",
      PLAIN,
      false,
    ],
    [
      "all",
      [SATISFY, solution(1), solution(2), status("ALL_SOLUTIONS"), OVER],
      { argv: ["-a"] },
      "2 solutions: all there are.",
      PLAIN,
      false,
    ],
    [
      "some of all, as the time was over",
      [SATISFY, solution(1), solution(2), OVER],
      { argv: ["-a"] },
      `2 solutions found, and there may be more: ${STOPPED}.`,
      PLAIN,
      true,
    ],
    [
      "some of all, by a solver that does not give all",
      [SATISFY, solution(1), SOON],
      { argv: ["--solver", "highs", "-a"] },
      "1 solution found, and there may be more.",
      PLAIN,
      true,
    ],
    [
      "none, proven",
      [MAXIMIZE, status("UNSATISFIABLE"), SOON],
      {},
      "No solution: the constraints cannot all hold.",
      "No solution: the constraints cannot all hold.",
      false,
    ],
    [
      "none or without a bound",
      [MAXIMIZE, status("UNSAT_OR_UNBOUNDED"), SOON],
      {},
      "No best solution: there is none at all, or the objective has no bound.",
      "No best solution: there is none at all, or the objective has no bound.",
      false,
    ],
    [
      "without a bound, after a solution",
      [MAXIMIZE, solution(1), status("UNBOUNDED"), SOON],
      {},
      "No solution is the best: the objective has no bound.",
      "No solution is the best: the objective has no bound.",
      false,
    ],
    [
      "none, as the time was over",
      [MAXIMIZE, status("UNKNOWN"), OVER],
      {},
      `No solution found: ${STOPPED}.`,
      `No solution found: ${STOPPED}.`,
      true,
    ],
    [
      "none, by a solver that ended just before its time was over",
      [MAXIMIZE, status("UNKNOWN"), { type: "end", time: LIMIT - 100 }],
      {},
      `No solution found: ${STOPPED}.`,
      `No solution found: ${STOPPED}.`,
      true,
    ],
    [
      "none, for a reason of the solver's",
      [SATISFY, status("UNKNOWN"), SOON],
      {},
      "No solution found: the solver does not say whether there is one.",
      PLAIN,
      false,
    ],
    [
      "nothing solved (-e, --version)",
      [SOON],
      {},
      "No solution to show: nothing was solved.",
      "No solution to show: nothing was solved.",
      false,
    ],
    [
      "an optimum with Gecode's own bounds",
      [MAXIMIZE, solution(1), status("OPTIMAL_SOLUTION"), SOON],
      {
        heard:
          "% GecodeSolverInstance::processFlatZinc: Warning: Unbounded variable x given maximum integer bounds, this may be incorrect: \n",
      },
      "The last solution is optimal. Gecode warns that this may be incorrect: the model gives no bounds for x.",
      "The last objective is proven to be the best. Gecode warns that this may be incorrect: the model gives no bounds for x.",
      false,
    ],
    [
      "none, by Chuffed with its own bounds",
      [
        SATISFY,
        ...["x", "X_INTRODUCED_0_"].map((name): Message => ({ type: "unbounded", name })),
        status("UNSATISFIABLE"),
        SOON,
      ],
      { argv: ["--solver", "chuffed"] },
      "No solution: the constraints cannot all hold. This may be incorrect: Chuffed looked only from -500,000,000 to 500,000,000 for x and others, as the model gives no bounds.",
      PLAIN,
      false,
    ],
    [
      "one, by Chuffed with its own bounds for an array",
      [SATISFY, { type: "unbounded", name: "X_INTRODUCED_0_" }, solution(1), SOON],
      { argv: ["--solver", "chuffed"] },
      "1 solution. There may be more: the argument -a asks for all. This may be incorrect: Chuffed looked only from -500,000,000 to 500,000,000 for some variables, as the model gives no bounds.",
      PLAIN,
      false,
    ],
  ];
  test.each(cases)("%s", (_, messages, more, solutions, best, early) => {
    const seen = shown(messages, more);
    expect(seen.solution.text).toBe(solutions);
    expect(seen.optimization.text).toBe(best);
    if (!more.why) expect(seen.early).toBe(early ? solutions : undefined);
  });
});

describe("a variable without bounds that nothing reaches", () => {
  const flat = [
    "array [1..1] of var int: xs:: output_array([1..1]) = [idle];",
    "array [1..1] of var int: ys = [reached];",
    "var int: idle;",
    "var int: reached;",
    "constraint int_lin_le([1],ys,3);",
    "solve  satisfy;",
    "",
  ].join("\n");
  const said = (name: string, argv: string[] = []) =>
    shown(
      [
        SATISFY,
        { type: "unbounded", name },
        { type: "flat", text: flat },
        solution(1),
        ...(argv.length > 0 ? [status("ALL_SOLUTIONS")] : []),
        SOON,
      ],
      { argv: ["--solver", "chuffed", ...argv] },
    ).solution.text;

  test("is no reason to doubt a solution, but one to doubt their number", () => {
    expect(said("idle")).not.toContain("incorrect");
    expect(said("reached")).toContain("may be incorrect");
    expect(said("idle", ["-a"])).toContain("may be incorrect");
  });

  test("is not warned of in the first output, where Gecode says it", () => {
    const found = new Found({ emit: () => {} }, [], LIMIT);
    found.add({ type: "flat", text: flat });
    const line = (name: string) =>
      `% Warning: Unbounded variable ${name} given maximum integer bounds, this may be incorrect: \n`;
    expect(found.hear(`${line("idle")}${line("reached")}`)).toBe(line("reached"));
    // As a number of solutions, 0 asks for all.
    const all = new Found({ emit: () => {} }, ["-n", "0"], LIMIT);
    all.add({ type: "flat", text: flat });
    expect(all.hear(line("idle"))).toBe(line("idle"));
  });
});

describe("a table with too many solutions", () => {
  const all = Array.from({ length: 1500 }, (_, i) => solution(i + 1));

  test("has the first ones", () => {
    const { rows, text } = shown([SATISFY, ...all, status("ALL_SOLUTIONS")]).solution;
    expect(text).toBe("1,500 solutions: all there are. The table has the first 1,000 of 1,500.");
    expect(rows.at(-1)).toEqual([1000, 1000]);
  });

  test("keeps the best one, also after those that are only counted", () => {
    const more: Message = { type: "more", solutions: 100 };
    const seen = shown([MAXIMIZE, ...all, more, solution(9), status("OPTIMAL_SOLUTION")]);
    expect(seen.solution.text).toBe(
      "The last solution is optimal. The table has the first 999 and the last of 1,601.",
    );
    expect(seen.solution.rows.at(-1)).toEqual([1601, 9]);
    expect(seen.optimization.rows.at(-1)).toEqual([0.09, 1601, 9]);
  });
});

describe("what a model draws with ide/vis.mzn", () => {
  const draws = (section: string, type: string, userData: object, page = `std/ide/${type}.html`) =>
    ({
      type: "trace",
      section,
      message: { url: page, userData: { type, ...userData } },
    }) satisfies Message;
  const found = (value: number, ...data: unknown[]): Message => ({
    type: "solution",
    output: {
      dzn: `_objective = ${value};\n`,
      ...Object.fromEntries(data.map((one, i) => [`mzn_vis_${i}`, one])),
    },
    time: 500,
  });
  const words = (items: Item[]) =>
    items.map(({ kind, text, data }) => {
      if (kind === "text/plain") return data;
      return text ?? (data as { rows?: unknown; steps?: unknown }).rows ?? data;
    });
  const LABELS = { seriesLabels: null, dataLabels: ["a", "b"] };

  test("is the best solution, and in the end a step for each, all on one scale", () => {
    const { drawing } = shown([
      draws("mzn_vis_0", "bar", LABELS),
      MAXIMIZE,
      found(1, [[1, -4]]),
      found(2, [[2, 0]]),
      status("OPTIMAL_SOLUTION"),
    ]);
    const [title, best, ...rest] = drawing;
    expect(words(drawing.slice(0, 2))).toEqual([
      "Solution 2 (objective 2)\n",
      "2 values as bars.\na: 2\nb: 0",
    ]);
    expect(title?.id).not.toBe(best?.id);
    // The steps take the place of both, and open at the best solution.
    const trace = rest.pop();
    expect(rest.map(({ id, op }) => [id, op])).toEqual([
      [title?.id, "clear"],
      [best?.id, "clear"],
    ]);
    const zero = { data: expect.stringContaining("stroke=") };
    expect(trace?.data).toMatchObject({
      start: 1,
      steps: [
        { title: "Solution 1 (objective 1)" },
        { title: "Solution 2 (objective 2)", items: [zero] },
      ],
    });
    // The line at zero stands where the other solution has a bar to its left.
    expect(best?.data).not.toContain("stroke=");
  });

  test("is words or a table where no picture is made of it, and never an error", () => {
    const { drawing } = shown([
      draws("mzn_vis_0", "line-time", { seriesLabels: ["cost"] }),
      draws("mzn_vis_1", "", {}, "mine.html"),
      draws("mzn_vis_2", "gantt", {}),
      SATISFY,
      found(1, [7], {}, { wrong: 1 }),
    ]);
    expect(words(drawing)).toEqual([
      [[0.5, 7]],
      "The model draws with a page of its own, mine.html. Only MiniZinc's IDE opens one.\n",
      "The data that the model gives std/ide/gantt.html are not drawn here.\n",
    ]);
  });

  test("is a graph with the solution's part of it, or with that part standing out", () => {
    const graph = {
      nodes: ["1", "2", "3"],
      nodeLabels: ["Rome", "Oslo", "Bonn"],
      from: ["1", "2"],
      to: ["2", "3"],
      edgeLabels: ["x", ""],
    };
    const { drawing } = shown([
      draws("mzn_vis_0", "graph", { ...graph, highlight: false }),
      draws("mzn_vis_1", "digraph", { ...graph, highlight: true }),
      SATISFY,
      // The first names an edge to a node that it leaves out, which has nowhere to lead.
      found(
        1,
        { ns: [true, true, false], es: [true, true] },
        { ns: [true, true, false], es: [true, false] },
      ),
    ]);
    expect(drawing.map(({ data }) => data)).toEqual([
      {
        layout: "layered",
        directed: false,
        nodes: [
          { id: "1", label: "Rome" },
          { id: "2", label: "Oslo" },
        ],
        edges: [{ from: "1", to: "2", label: "x" }],
      },
      {
        layout: "layered",
        nodes: [
          { id: "1", label: "Rome", strong: true },
          { id: "2", label: "Oslo", strong: true },
          { id: "3", label: "Bonn" },
        ],
        edges: [
          { from: "1", to: "2", label: "x", strong: true },
          { from: "2", to: "3" },
        ],
      },
    ]);
  });

  test("is a sentence where there is nothing to draw", () => {
    expect(words(shown([SATISFY, found(1), SOON]).drawing)).toEqual([
      expect.stringContaining('"ide/vis.mzn"'),
    ]);
    expect(words(shown([SATISFY, status("UNSATISFIABLE"), SOON]).drawing)).toEqual([
      "No solution: the constraints cannot all hold.\n",
    ]);
  });
});

describe("the flat model", () => {
  const HEAD = "% Command line invocation: minizinc --fzn /dev/flat\n";
  const flat = (text: string) => shown([MAXIMIZE, { type: "flat", text }]).flatzinc;

  test("is whole, without this package's own arguments", () => {
    expect(flat(`${HEAD}var int: x;\n`)).toMatchObject({
      code: "var int: x;\n",
      text: "undefined",
    });
  });

  test("says that it is cut, at a line", () => {
    const line = "var int: x;\n";
    // As solver.ts sends it: one character more than is shown.
    const { code, text } = flat((HEAD + line.repeat(MAX_FLAT)).slice(0, MAX_FLAT + 1));
    expect(text).toBe("The flat model is longer than 524,288 characters: this is its start.");
    expect(code?.endsWith(`\n${line}`)).toBe(true);
  });

  test("says why there is none", () => {
    expect(shown([]).flatzinc.text).toBe("No flat model: nothing was compiled.");
    expect(shown([MAXIMIZE]).flatzinc.text).toBe(
      "No flat model: MiniZinc gives none with these arguments.",
    );
  });
});

test("the values of --output-mode json make the tables too, and long numbers stay whole", () => {
  const json = '{  "x" : 9007199254740993,  "y" : [1, 2],  "_objective" : 5}';
  const { rows } = shown([MAXIMIZE, { type: "solution", output: { json } }]).optimization;
  expect(rows).toEqual([[0, 1, 5]]);
  expect(shown([SATISFY, { type: "solution", output: { json } }]).solution.rows).toEqual([
    [1, "9007199254740993", "[1, 2]"],
  ]);
});

test("a run that is ended at its limit prints the best solution it had", async () => {
  vi.stubGlobal("Worker", ThreadWorker);
  const said = [MAXIMIZE, solution(1), solution(2)].map((event) => ({ event }));
  const engine = {
    module: new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])),
    script: `onmessage = () => { postMessage({ said: ${JSON.stringify(said)} }); for (;;); };`,
    library: {},
  };
  let printed = "";
  let ended = "";
  const input = { text: "", firstLine: 0, stdin: "", argv: ["--time-limit", String(LIMIT)] };
  solve(
    engine,
    input,
  )({
    emit: (part, items) => {
      if (part === "run") for (const { data } of items) printed += (data as { text: string }).text;
    },
    print: (_part, _stream, text) => {
      printed += text;
    },
    step: () => {},
    end: (status) => {
      ended = status;
    },
  });
  // Two timers are the run's own, a third one draws the solutions when they came.
  while (vi.getTimerCount() < 3) await new Promise((resolve) => setImmediate(resolve));
  vi.advanceTimersByTime(60_000);
  expect(ended).toBe("ok");
  expect(printed).toBe(
    `x = 2;\n----------\nThe last solution is the best found, not proven optimal: ${STOPPED}.\n`,
  );
});

test("the arguments: the reader's limit, and this package's own options where they fit", () => {
  const input = { text: "", firstLine: 0, stdin: " ", argv: ["-a"] };
  expect(argumentsOf(input).slice(-4)).toEqual(["--time-limit", "60000", "model.mzn", "-a"]);
  expect(argumentsOf({ ...input, argv: ["--time-limit", "9"] })).not.toContain("60000");
  expect(argumentsOf({ ...input, stdin: "{}" })).toContain("data.json");
  expect(argumentsOf(input)).toContain("--output-time");
  expect(argumentsOf({ ...input, argv: ["-c"] })).not.toContain("--output-time");
  expect(limitOf(["-t", "1000"])).toMatchObject({ ms: 61_000, whole: false });
});

test("a refusal names the other solvers", () => {
  expect(notTheModel([])).toMatch(/--solver chuffed, highs or cbc\.\n$/);
  expect(notTheModel(["--solver", "org.chuffed.chuffed"])).toMatch(/--solver gecode, highs or cbc/);
  expect(notTheModel([], "cannot handle constraint: float_lin_lt")).toMatch(
    /--solver highs or cbc/,
  );
});
