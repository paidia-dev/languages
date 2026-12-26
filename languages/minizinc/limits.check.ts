/**
 * Checks what a run does beyond the examples: the reader's data and arguments reach MiniZinc, and
 * each solver; a search or a compilation that does not end stops at its limit and shows the best it
 * found; a full memory is said and leaves the next run a fresh MiniZinc; runs of several documents
 * at once do not mix, and Stop ends one of them only; lines count from the reader's first. Then the
 * editor's mark behind letters of several bytes. Run by the `minizinc-limits` check, under Node.js
 * in the world the sandbox frame gives a worker:
 *
 *   node languages/minizinc/limits.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";
import { startRuns } from "../runs.check.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: limits.check.ts <package-dir>");
const { expect, report, together, close } = await startRuns(dir, ".mzn");

/** A bag of things: each solver finds the same best value. */
const BAG = `int: room;
array[int] of int: size = [3, 4, 5, 8, 9];
array[int] of int: worth = [4, 5, 7, 10, 13];
array[index_set(size)] of var 0..1: take;
constraint sum(i in index_set(size))(size[i] * take[i]) <= room;
var int: total = sum(i in index_set(size))(worth[i] * take[i]);
solve maximize total;
output ["total \\(total)\\n"];
`;
/** More pigeons than holes, without the constraint that would see it at once. */
const PIGEONS = `array[1..13] of var 1..12: hole;
constraint forall(i, j in 1..13 where i < j)(hole[i] != hole[j]);
solve satisfy;
`;
/** Better and better for a long time: marks on a ruler, all distances different. */
const RULER = `include "alldifferent.mzn";
int: n = 13;
array[1..n] of var 0..n * n: mark;
constraint mark[1] = 0 /\\ forall(i in 1..n - 1)(mark[i] < mark[i + 1]);
constraint alldifferent([mark[j] - mark[i] | i, j in 1..n where i < j]);
solve :: int_search(mark, input_order, indomain_min) minimize mark[n];
`;
/** Many good ways to fill a bag with ten limits: no proof in the time of this check. */
const KNAPSACK = `int: n = 100;
array[1..10, 1..n] of int: size =
  array2d(1..10, 1..n, [(i * j * 7919 + j * j * 104729 + i * i * 31) mod 997 + 5 | i in 1..10, j in 1..n]);
array[1..n] of int: worth = [sum(i in 1..10)(size[i, j]) div 10 + (j * 7877) mod 500 | j in 1..n];
array[1..n] of var 0..1: take;
constraint forall(i in 1..10)(sum(j in 1..n)(size[i, j] * take[j]) <= sum(j in 1..n)(size[i, j]) div 2);
solve maximize sum(j in 1..n)(worth[j] * take[j]);
`;
/** Computes for minutes before there is anything to solve. */
const COMPUTE = `function int: count(int: n) = if n = 0 then 0 else 1 + count(n - 1) endif;
int: all = sum(i in 1..100000000)(count(100));
var 1..all: x;
solve satisfy;
`;

for (const solver of ["gecode", "chuffed", "highs", "cbc"])
  await expect(
    `data and arguments reach MiniZinc, and ${solver} solves`,
    BAG,
    ["run", "optimization"],
    { stdin: "room = 15;\n", argv: ["--solver", solver] },
    (run, way) =>
      run.status === "ok" &&
      run.printed === "total 20\n----------\n==========\n" &&
      way.tables[0]?.rows.at(-1)?.[2] === 20 &&
      way.plain === "The last objective is proven to be the best.\n",
  );
await expect(
  "data may be JSON",
  "int: n;\narray[1..n] of var 1..n: q;\nconstraint q[1] > q[n];\n",
  ["solution"],
  { stdin: '{ "n": 2 }', argv: ["-a"] },
  (all) =>
    all.plain === "1 solution: all there are.\nq:\n" &&
    JSON.stringify(all.tables[0]) === '{"columns":["Solution","q"],"rows":[[1,"[2, 1]"]]}',
);
await expect(
  "a search ends at the reader's limit, in MiniZinc's words",
  PIGEONS,
  ["run", "solution"],
  { argv: ["--time-limit", "1000"] },
  (run, solution) =>
    run.status === "ok" &&
    run.printed === "=====UNKNOWN=====\nNo solution found: stopped after 1 second.\n" &&
    solution.plain === "No solution found: stopped after 1 second.\n",
);
for (const solver of ["gecode", "chuffed"])
  await expect(
    `an optimization that reaches the limit shows the best found (${solver})`,
    RULER,
    ["run", "optimization"],
    { argv: ["--time-limit", "3000", "--solver", solver] },
    (run, way) =>
      run.status === "ok" &&
      run.printed.startsWith("mark = [0, ") &&
      run.printed.endsWith(
        "\n----------\nThe last solution is the best found, not proven optimal: stopped after 3 seconds.\n",
      ) &&
      (way.tables[0]?.rows.length ?? 0) > 1 &&
      way.plain ===
        "The last objective is the best found, not proven to be the best: stopped after 3 seconds.\n",
  );
await expect(
  "Cbc sees its limit, and ends by itself",
  KNAPSACK,
  ["run", "optimization", "statistics"],
  { argv: ["--time-limit", "3000", "--solver", "cbc"] },
  (run, way, statistics) =>
    run.status === "ok" &&
    /\n-{10}\nThe last solution is the best found, not proven optimal/.test(run.printed) &&
    way.plain.startsWith("The last objective is the best found, not proven to be the best") &&
    // They come at the end, which the worker does not reach when it is ended.
    statistics.tables[0]?.rows.some(
      ([of, name, value]) => of === "Solver" && name === "solveTime" && Number(value) > 0,
    ) === true,
);
await expect(
  "a compilation that does not end is stopped, and says so",
  COMPUTE,
  ["run", "solution", "flatzinc"],
  { argv: ["--time-limit", "1000"] },
  (run, solution, flat) =>
    run.status === "ok" &&
    run.printed === "No solution found: stopped after 1 second.\n" &&
    solution.plain === "No solution found: stopped after 1 second.\n" &&
    flat.plain === "No flat model: stopped after 1 second.\n",
);
await expect(
  "a full memory ends the run and is said",
  `function string: long(int: n) =
  if n = 0 then "x" else let { string: half = long(n - 1) } in half ++ half endif;
output [long(31)];
`,
  ["run"],
  {},
  (run) => run.status === "error" && /out of memory|bad_alloc/i.test(run.printed),
);
await expect(
  "the run after it is a fresh one",
  "var 3..3: x;\n",
  ["run"],
  {},
  (run) => run.status === "ok" && run.printed === "x = 3;\n----------\n",
);
for (const [solver, reason, others] of [
  ["gecode", "cannot handle constraint: int_pow", "chuffed, highs or cbc.\n"],
  ["chuffed", "int_pow is not yet supported", "gecode, highs or cbc.\n"],
] as const)
  await expect(
    `what ${solver} cannot take is said, with the way out`,
    "var 0..5: y;\nvar 1..40: z;\nconstraint z = pow(2, y);\n",
    ["run"],
    { argv: ["--solver", solver] },
    (run) =>
      run.status === "error" &&
      run.printed.includes(reason) &&
      run.printed.endsWith(`--solver ${others}`),
  );
await expect(
  "lines count from the reader's first, and a hidden line is named",
  "function int: f(int: n) = if n = 0 then [1][2] else f(n - 1) endif;\n\nint: x = f(1);\n",
  ["run"],
  { firstLine: 2 },
  (run) =>
    run.status === "error" &&
    run.printed.includes("model.mzn:hidden line 1.") &&
    run.printed.includes("model.mzn:1."),
);
await expect(
  "a thousand solutions are printed, all are counted",
  "array[1..14] of var bool: b;\n",
  ["run", "solution"],
  { argv: ["-a"] },
  (run, solution) =>
    run.printed.includes("The first 1,000 solutions are printed;") &&
    run.printed.endsWith("==========\n") &&
    solution.plain ===
      "16,384 solutions: all there are. The table has the first 1,000 of 16,384.\n" &&
    solution.tables[0]?.rows.length === 1000 &&
    solution.tables[0]?.rows.at(-1)?.[0] === 1000,
);
await expect(
  "a best solution that gets better by almost nothing is counted too, and the last one stays",
  "var 0.0..10.0: x;\nvar 0.0..10.0: y;\nconstraint 2.0*x + 3.0*y <= 12.0;\nsolve maximize x + y;\n",
  ["run", "solution"],
  { argv: ["--time-limit", "4000"] },
  (run, solution) =>
    run.status === "ok" &&
    /\nx = \S+;\ny = \S+;\n-{10}\nThe last solution is the best found/.test(run.printed) &&
    solution.plain.startsWith("The last solution is the best found, not proven optimal") &&
    solution.tables[0]?.rows.length === 1000 &&
    Number(solution.tables[0]?.rows.at(-1)?.[0]) > 1000,
);
await together(
  { text: PIGEONS },
  [
    ["var 1..3: x;\n", "solution", { argv: ["-a"] }, (all) => all.tables[0]?.rows.length === 3],
    [
      "var 5..5: y;\n",
      "solution",
      {},
      (one) => JSON.stringify(one.tables[0]) === '{"columns":["Solution","y"],"rows":[[1,5]]}',
    ],
  ],
  {
    text: "var 7..7: z;\n",
    right: (run) => run.status === "ok" && run.printed === "z = 7;\n----------\n",
  },
);

const editor = await startPackage(dir, { roles: ["lsp"], variant: 0 });
for (const before of ['"ab"', '"é"', '"éé"', '"😀"']) {
  const began = performance.now();
  const text = `string: s = ${before} ++ zzz;`;
  const uri = editor.open(text, { uri: "playground:///check/place.mzn" });
  const found = await editor.diagnostics(uri, { timeoutMs: 60_000 });
  const marked = found.map(({ range }) => text.slice(range.start.character, range.end.character));
  report(`the mark behind ${before}`, marked.join("|") === "zzz", began, found);
}
await editor.close();

await close();
