/**
 * The run worker of the egglog package, with two outputs of one run:
 *
 * - `run`: each command's answer as egglog prints it (`text/x-ansi`), and a verdict for each
 *   `check` and `fail`, on which egglog's own command line is silent. An error ends the run with
 *   egglog's message on stderr and a diagnostic at its place; the answers before it stay.
 * - `graph`: the e-graph the program left, or had when an error ended it (engine/src/graph.rs).
 *
 * A program reads nothing, so the same text gives the same answers: whichever output is asked
 * first runs it, and the other shows that run.
 *
 * Nothing interrupts egglog from outside, so a schedule that never ends is the host's timeout,
 * which restarts this worker (the framework's docs/protocol.md §4.4).
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { serve } from "@paidia/worker";
import { type Engine, loadEngine, type Outcome, VERSION } from "./engine.ts";
import { errorItems, graphItems, type Verdict, verdicts } from "./items.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

type Answer = Parameters<Parameters<Engine["run"]>[3]>;

async function start(outputs: OutputDecl[]) {
  const engine = await loadEngine();
  let last: { program: string; answers: Answer[]; outcome: Outcome } | undefined;

  /** The program's run: the last one, if it was this program's. */
  const execute = (
    prelude: string,
    text: string,
    firstLine: number,
    write: (...answer: Answer) => void,
  ): Outcome => {
    const program = JSON.stringify([prelude, text, firstLine]);
    if (last?.program === program) {
      for (const answer of last.answers) write(...answer);
      return last.outcome;
    }
    last = undefined;
    const answers: Answer[] = [];
    const outcome = engine.run(prelude, text, firstLine, (...answer) => {
      answers.push(answer);
      write(...answer);
    });
    last = { program, answers, outcome };
    return outcome;
  };

  const hidden = (context: { role: string; text: string }[]) =>
    context
      .filter((c) => c.role === "prelude" || c.role === "setup")
      .map((c) => c.text)
      .join("\n");

  serve({
    name: "egglog",
    version: VERSION,
    outputs,
    produce: {
      run: ({ document, context, firstLine, emit }) => {
        let text = "";
        let checks: Verdict[] = [];
        // Answers are sent at most every 40 ms, but the first at once, and all
        // before a schedule: one that never ends (the timeout) still shows them.
        let flushed = Number.NEGATIVE_INFINITY;
        const flush = () => {
          const items: Item[] = [];
          if (text !== "") {
            items.push({ kind: "text/x-ansi", data: { stream: "stdout", text } });
          }
          if (checks.length > 0) items.push(verdicts(checks));
          text = "";
          checks = [];
          if (items.length > 0) emit(items);
          flushed = performance.now();
        };
        const outcome = execute(hidden(context), document.text, firstLine, (kind, answer) => {
          if (kind === "schedule") {
            flush();
            return;
          }
          if (kind === "check") checks.push(JSON.parse(answer) as Verdict);
          else {
            // The verdicts so far come before what is printed after them.
            if (checks.length > 0) flush();
            if (kind === "out") text += answer;
            else {
              flush();
              emit([
                { kind: "text/x-ansi", data: { stream: "stderr", text: `warning: ${answer}\n` } },
              ]);
            }
          }
          if (performance.now() - flushed > 40) flush();
        });
        flush();
        return outcome.report === null
          ? { status: "ok", items: [] }
          : { status: "error", items: errorItems(outcome) };
      },
      graph: ({ document, context, firstLine }) => {
        const outcome = execute(hidden(context), document.text, firstLine, () => {});
        const items = graphItems(engine.graph(), outcome);
        return outcome.report === null
          ? { status: "ok", items }
          : { status: "error", items: [...items, ...errorItems(outcome)] };
      },
    },
  });
}

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<{ outputs: OutputDecl[] }>)
    .then((config) => start(config.outputs)),
);
