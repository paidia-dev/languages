import type { Item } from "@paidia/protocol";
import { expect, test, vi } from "vitest";
import { type Answer, type Context, Ended, type Engine, endedItself } from "./engine.ts";
import { LIMIT_MS } from "./messages.ts";
import { type Part, Solve } from "./solve.ts";

/** A Z3 that answers from `answers`, by command, and counts what it is asked. */
function fake(answers: Record<string, string>, enabled: string[] = []) {
  const asked: string[] = [];
  const context: Context = {
    evaluate(text): Answer {
      asked.push(text);
      const answer = answers[text] ?? "";
      const error = /^error: (.*)/.exec(answer)?.[1];
      return error
        ? { text: "", messages: [{ severity: 1, text: error, place: { line: 1, column: 1 } }] }
        : { text: answer, messages: [] };
    },
    reason: () => "(incomplete quantifiers)",
    enabled: (what) => enabled.includes(what),
    declared: () => [],
    builtins: () => [],
    close: () => {},
  };
  const engine: Engine = { version: "0", open: () => context };
  return { engine, asked };
}

async function part(
  solve: Solve,
  name: Part,
  signal = new AbortController().signal,
  items: Item[] = [],
) {
  const steps: string[] = [];
  const status = await solve.read(
    name,
    { emit: (more) => items.push(...more), step: (step) => steps.push(step) },
    signal,
  );
  return { status, steps, shown: items.map((i) => i.data) };
}

test("one solve gives every output its part, whichever asks first", async () => {
  const { engine, asked } = fake({
    "(check-sat)": "sat\n",
    "(get-model)": "((define-fun x () Int 1))",
  });
  const solve = new Solve(engine, "(check-sat)", 0);
  const [model, run] = await Promise.all([part(solve, "model"), part(solve, "run")]);
  expect(model.shown).toEqual([
    { columns: ["Symbol", "Sort", "Value"], rows: [["x", "Int", "1"]] },
  ]);
  expect(run).toEqual({
    status: "ok",
    steps: ["check-sat at line 1", "the model of check-sat at line 1"],
    shown: [{ stream: "stdout", text: "sat\n" }],
  });
  // After the end too.
  expect((await part(solve, "core")).shown).toEqual([
    "No unsat core: no check-sat answered unsat.\n",
  ]);
  expect(asked).toEqual(["(check-sat)", "(get-model)"]);
});

test("a core with its assertions and a proof, or how to have them", async () => {
  const answers = {
    "(check-sat)": "unsat\n",
    "(get-unsat-core)": "(low)\n",
    "(get-proof)": "((proof false))\n",
  };
  const text = "(assert (! (> x 1) :named low))\n(check-sat)";
  const given = new Solve(fake(answers, ["core", "proof"]).engine, text, 0);
  expect((await part(given, "core")).shown).toEqual([
    { columns: ["Name", "Assertion"], rows: [["low", "(> x 1)"]] },
  ]);
  expect((await part(given, "proof")).shown).toEqual([
    { language: "smtlib", text: "((proof false))" },
  ]);
  // Each links to its check-sat.
  const linked: Item[] = [];
  for (const name of ["core", "proof"] as const) await part(given, name, undefined, linked);
  expect(linked.map(({ source }) => source?.start.line)).toEqual([1, 1]);
  const unset = new Solve(fake(answers).engine, text, 0);
  expect((await part(unset, "core")).shown).toEqual([
    "No unsat core: write (set-option :produce-unsat-cores true) at the start of the script.\n",
  ]);
});

test("each part says which check-sat it belongs to, and which have none", async () => {
  const { engine } = fake({
    "(check-sat)": "sat\n",
    "(check-sat-using smt)": "unsat\n",
    "(get-model)": "((define-fun x () Int 1))",
  });
  const solve = new Solve(engine, "(check-sat-using smt)\n(check-sat)\n(check-sat-using smt)", 0);
  expect((await part(solve, "model")).shown).toEqual([
    "check-sat-using at line 1: unsat, no model\n",
    "check-sat at line 2: sat\n",
    { columns: ["Symbol", "Sort", "Value"], rows: [["x", "Int", "1"]] },
    "check-sat-using at line 3: unsat, no model\n",
  ]);
  expect((await part(solve, "core")).shown).toEqual([
    "No unsat core: write (set-option :produce-unsat-cores true) at the start of the script.\n",
  ]);
});

test("a part Z3 does not give says why, in its own output", async () => {
  const { engine } = fake(
    { "(check-sat)": "unsat\n", "(get-proof)": "error: proof is not available" },
    ["proof"],
  );
  const solve = new Solve(engine, "(check-sat)", 0);
  expect((await part(solve, "proof")).shown).toEqual([
    "The proof cannot be shown: proof is not available.\n",
  ]);
  expect((await part(solve, "run")).status).toBe("ok");
});

test("a core names what Z3 took, not what it refused", async () => {
  const refused = "(assert (! (< x 100) :named a))";
  const { engine } = fake(
    { [refused]: "error: a is defined", "(check-sat)": "unsat\n", "(get-unsat-core)": "(a b)\n" },
    ["core"],
  );
  const text = `(assert (! (> x 5) :named a))\n${refused}\n(assert (! (< x 3) :named b))\n(check-sat)`;
  expect((await part(new Solve(engine, text, 0), "core")).shown).toMatchObject([
    {
      rows: [
        ["a", "(> x 5)"],
        ["b", "(< x 3)"],
      ],
    },
  ]);
});

test("an error counts lines from the reader's code and does not end the script", async () => {
  const { engine } = fake({
    "(oops)": "error: unknown command",
    "(hidden)": "error: unknown command",
    "(check-sat)": "unknown\n",
  });
  const run = await part(new Solve(engine, "(hidden)\n(oops)\n(check-sat)", 1), "run");
  expect(run.status).toBe("error");
  expect(run.steps[0]).toBe("hidden in the hidden lines before the code");
  expect(run.shown).toEqual([
    {
      stream: "stderr",
      text: '(error "in the hidden lines before the code: unknown command")\n',
    },
    { stream: "stderr", text: '(error "line 1 column 1: unknown command")\n' },
    { stream: "stdout", text: "unknown\n" },
    { stream: "stdout", text: "; incomplete quantifiers\n" },
  ]);
});

test("an error among the answers and a command stopped at the limit fail the run", async () => {
  const { engine } = fake({ "(eval y)": '(error "evaluator failed: y")\n' });
  expect((await part(new Solve(engine, "(eval y)", 0), "run")).status).toBe("error");

  const clock = vi.spyOn(performance, "now");
  let now = 0;
  clock.mockImplementation(() => now);
  const context = fake({ "(simplify t)": "t\n" }).engine.open("run");
  const slow: Engine = {
    version: "0",
    open: () => ({
      ...context,
      evaluate: (text, limit) => {
        now += LIMIT_MS;
        return context.evaluate(text, limit);
      },
    }),
  };
  const run = await part(new Solve(slow, "(simplify t)", 0), "run");
  clock.mockRestore();
  expect(run.status).toBe("error");
  expect(run.shown).toEqual([
    { stream: "stdout", text: "t\n" },
    {
      stream: "stderr",
      text: '(error "line 1 column 1: stopped at the time limit of 20 seconds")\n',
    },
  ]);
});

test("cancelled by the last output that reads it, a solve that waits asks Z3 nothing", async () => {
  const { engine, asked } = fake({});
  const cancel = new AbortController();
  const solve = new Solve(engine, "(push)", 0);
  const status = part(solve, "run", cancel.signal);
  cancel.abort();
  expect(solve.stopped).toBe(true);
  await status;
  // Its turn would have been before this one's.
  await part(new Solve(engine, "(pop)", 0), "run");
  expect(asked).toEqual(["(pop)"]);
});

test("a solve that a new run replaces tells who still reads it, before the next turn", async () => {
  const { engine, asked } = fake({});
  const other = part(new Solve(engine, "(push)", 0), "run");
  const solve = new Solve(fake({ "(check-sat)": "sat\n" }).engine, "(check-sat)", 0);
  const reading = [part(solve, "run"), part(solve, "model")];
  solve.stop();
  expect((await Promise.all(reading)).map(({ status, shown }) => [status, shown])).toEqual([
    ["error", [{ stream: "stderr", text: "Stopped: the script runs again.\n" }]],
    ["error", ["Stopped: the script runs again.\n"]],
  ]);
  expect(asked).toEqual([]);
  await other;
});

test.each([
  [
    new Ended("the browser has no memory for another Z3"),
    "the browser has no memory for another Z3",
  ],
  [endedItself(3), "Z3 ended with exit status 3"],
])("if Z3 cannot go on, every output says why: %s", async (error, why) => {
  const engine: Engine = {
    version: "0",
    open: () => {
      throw error;
    },
  };
  const solve = new Solve(engine, "(check-sat)", 0);
  expect((await part(solve, "run")).shown).toEqual([
    { stream: "stderr", text: `(error "${why}; the script ends here")\n` },
  ]);
  expect((await part(solve, "core")).shown).toEqual([`No unsat core: ${why}.\n`]);
});
