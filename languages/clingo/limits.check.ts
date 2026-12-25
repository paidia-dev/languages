/**
 * Checks what a run does beyond the examples: the reader's input and arguments reach clingo, and a
 * wrong one is an error; a search or a grounding that does not end stops at its limit and shows what
 * it found; what clingo reports of an enumeration, or of several calls of `solve`, is told as that;
 * a full memory is said and leaves the next run a fresh clingo; runs of several documents at once do
 * not mix, and Stop ends one of them only; lines count from the reader's first; Python is refused in
 * clingo's words. Run by the `clingo-limits` check, under Node.js in the world the sandbox frame gives a
 * worker:
 *
 *   node languages/clingo/limits.check.ts <package-dir>
 */
import { startRuns } from "../runs.check.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: limits.check.ts <package-dir>");
const { expect, together, close } = await startRuns(dir, ".lp");

/** More pigeons than holes: clasp cannot tell in any time a reader waits. */
const PIGEONS = `pigeon(1..12). hole(1..11).
{ in(P,H) : hole(H) } = 1 :- pigeon(P).
:- in(P,H), in(Q,H), P < Q.
`;
/** Counts without an end while it grounds. */
const COUNT = "n(0). n(N+1) :- n(N), N < 2000000000.\n";

await expect(
  "the input is a second file, the arguments are clingo's",
  "{ pick(X) : item(X) } = n.\n#const n = 1.\n#show pick/1.\n",
  ["answers", "run"],
  { stdin: "item(a;b;c).\n", argv: ["-c", "n=2", "0"] },
  (answers, run) =>
    answers.status === "ok" &&
    answers.plain === "3 answer sets: the search is complete.\n" &&
    answers.tables[0]?.rows.length === 3 &&
    run.printed.includes("Models       : 3\n"),
);
await expect(
  "a search ends at the reader's limit, with clingo's summary",
  PIGEONS,
  ["run", "answers"],
  { argv: ["--time-limit=1"] },
  (run, answers) =>
    run.status === "ok" &&
    run.printed.includes("TIME LIMIT   : 1\n") &&
    answers.plain === "No answer set found: the search was stopped.\n",
);
await expect(
  "a wrong argument is an error",
  "a.\n",
  ["run", "ground"],
  { argv: ["--no-such-option"] },
  (run, ground) =>
    run.status === "error" &&
    run.printed.includes("unknown option: 'no-such-option'") &&
    ground.status === "error",
);
await expect(
  "answer sets that are listed with their costs are not called steps to a best one",
  "{ a; b }. #minimize { 1 : a; 2 : b }.\n",
  ["answers", "optimization"],
  { argv: ["--opt-mode=enum", "0"] },
  (answers, way) =>
    answers.plain === "4 answer sets: the search is complete.\n" &&
    way.plain.startsWith("clingo listed answer sets with their costs"),
);
await expect(
  "the end of the last of several solve calls is not that of all",
  `#script (lua)
function main(prg)
  prg:ground({{"base", {}}})
  prg:solve()
  prg:ground({{"more", {}}})
  prg:solve()
end
#end.
{ a; b }.
#program more.
:- a. :- not a.
`,
  ["answers"],
  {},
  (answers) => answers.plain.startsWith("1 answer set in 2 solve calls.\n"),
);
await expect(
  "an optimization that reaches the limit shows the best found",
  `item(1..60). { take(X) : item(X) }.
:- take(X), take(Y), X < Y, (X*Y + X + Y) \\ 7 == 3.
#maximize { (X*37) \\ 41 + 1,X : take(X) }.
${PIGEONS.replace(/in\(P,H\) : hole\(H\)/, "in(P,H) : hole(H)")}`.replace(
    ":- in(P,H), in(Q,H), P < Q.",
    ":~ in(P,H), in(Q,H), P < Q. [1@2,P,Q]",
  ),
  ["optimization", "answers"],
  { argv: ["--time-limit=2"] },
  (way, answers) =>
    way.tables[0]?.columns.join() ===
      "Seconds,Answer,Cost at priority 2,Cost at priority 0,Bound" &&
    way.plain.startsWith(
      "The last cost is the best found, not proven to be the best: the search was stopped",
    ) &&
    answers.plain.startsWith(
      "The last answer set is the best found, not proven optimal: the search was stopped.",
    ),
);
await expect(
  "a grounding that does not end is stopped, and says so",
  COUNT,
  ["run", "answers", "ground"],
  { argv: ["--time-limit=1"] },
  (run, answers, ground) =>
    run.status === "ok" &&
    run.printed.endsWith("No answer set found: stopped after 1 second.\n") &&
    answers.plain === "No answer set found: stopped after 1 second.\n" &&
    ground.code.startsWith("n(0).\nn(1).\n") &&
    ground.plain.startsWith("The ground program is longer than"),
);
await expect(
  "a full memory ends the run and is said",
  "n(1..3000). p(X,Y,Z) :- n(X), n(Y), n(Z).\n",
  ["run", "answers"],
  {},
  (run, answers) =>
    run.status === "error" &&
    run.printed.includes("he program needs more memory than there is here (1 GB)") &&
    answers.plain.includes("needs more memory than there is here (1 GB)"),
);
await expect(
  "a script's own error with those words is no full memory",
  '#script (lua)\nfunction main(prg)\n  error("std::bad_alloc")\nend\n#end.\n',
  ["run"],
  {},
  (run) => run.status === "error" && !run.printed.includes("needs more memory"),
);
await expect(
  "the run after it is a fresh one",
  "a.\n",
  ["run"],
  {},
  (run) => run.status === "ok" && /Answer: 1 [^\n]*\na\nSATISFIABLE\n/.test(run.printed),
);
await expect(
  "lines count from the reader's first, and a hidden line is named",
  "a :- not b(X).\nb(1).\nc :- not b(X).\n",
  ["run"],
  { firstLine: 2 },
  (run) =>
    run.status === "error" &&
    run.printed.includes("program.lp:hidden line 1:") &&
    run.printed.includes("program.lp:1:1-15: error: unsafe variables"),
);
await expect(
  "Python is refused in clingo's words",
  "#script (python)\nprint(1)\n#end.\n",
  ["run"],
  {},
  (run) => run.status === "error" && run.printed.includes("python support not available"),
);
await expect(
  "a thousand answer sets are printed, all are counted",
  "{ a(1..14) }.\n",
  ["run", "answers"],
  { argv: ["0"] },
  (run, answers) =>
    run.printed.includes("The first 1,000 answer sets are printed;") &&
    run.printed.includes("Models       : 16384\n") &&
    answers.plain ===
      "16,384 answer sets: the search is complete. The table has the first 1,000 of 16,384.\n" &&
    answers.tables[0]?.rows.length === 1000,
);

await together(
  { text: PIGEONS },
  [
    ["{ a(1..3) }.\n", "answers", { argv: ["0"] }, (all) => all.tables[0]?.rows.length === 8],
    [
      "b(1..3).\n#show b/1.\n",
      "answers",
      {},
      (one) => JSON.stringify(one.tables[0]?.rows) === '[[1,"b(1) b(2) b(3)"]]',
    ],
  ],
  {
    text: "c.\n",
    right: (run) => run.status === "ok" && run.printed.includes("\nc\nSATISFIABLE\n"),
  },
);

await close();
