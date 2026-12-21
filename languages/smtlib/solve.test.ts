import type { Item } from "@paidia/protocol";
import { expect, test, vi } from "vitest";
import type { Answer, Context, Engine } from "./engine.ts";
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
    result: () => "none",
    reason: () => "(incomplete quantifiers)",
    enabled: (what) => enabled.includes(what),
    declared: () => [],
    builtins: () => [],
  };
  const engine: Engine = { version: "0", open: () => context };
  return { engine, asked };
}

async function part(solve: Solve, name: Part, signal = new AbortController().signal) {
  const items: Item[] = [];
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
    steps: ["check-sat at line 1"],
    shown: [{ stream: "stdout", text: "sat\n" }],
  });
  // After the end too.
  expect((await part(solve, "core")).shown).toEqual([
    "No unsat core: no check-sat answered unsat.",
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
  const unset = new Solve(fake(answers).engine, text, 0);
  expect((await part(unset, "core")).shown).toEqual([
    "No unsat core: write (set-option :produce-unsat-cores true) at the start of the script.",
  ]);
});

test("an error counts lines from the reader's code and does not end the script", async () => {
  const { engine } = fake({ "(oops)": "error: unknown command", "(check-sat)": "unknown\n" });
  const run = await part(new Solve(engine, "(push)\n(oops)\n(check-sat)", 1), "run");
  expect(run.status).toBe("error");
  expect(run.shown).toEqual([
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

test("stops when the last output that reads it is cancelled", async () => {
  const cancel = new AbortController();
  const solve = new Solve(fake({}).engine, "(push)", 0);
  const status = part(solve, "run", cancel.signal);
  cancel.abort();
  expect(solve.stopped).toBe(true);
  await status;
});
