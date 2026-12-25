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
import { serve, type Server, type TextDocument } from "@paidia/worker";
import { type Engine, loadEngine, type Outcome, VERSION } from "./engine.ts";
import { errorItems, graphItems, type Verdict, verdicts } from "./items.ts";

type Answer = Parameters<Parameters<Engine["run"]>[2]>;

async function start(): Promise<Server> {
  const engine = await loadEngine();
  let last: { program: string; answers: Answer[]; outcome: Outcome } | undefined;

  /** The program's run: the last one, if it was this program's. */
  const execute = (
    { text, firstLine }: TextDocument,
    write: (...answer: Answer) => void,
  ): Outcome => {
    const program = JSON.stringify([text, firstLine]);
    if (last?.program === program) {
      for (const answer of last.answers) write(...answer);
      return last.outcome;
    }
    last = undefined;
    const answers: Answer[] = [];
    const outcome = engine.run(text, firstLine, (...answer) => {
      answers.push(answer);
      write(...answer);
    });
    last = { program, answers, outcome };
    return outcome;
  };

  return {
    name: "egglog",
    version: VERSION,
    produce: {
      run: ({ document, emit, print }) => {
        let checks: Verdict[] = [];
        let sent = Number.NEGATIVE_INFINITY;
        // The verdicts in a row are one item, after what was printed before them. `emit` sends first what
        // `print` still holds.
        const flush = () => {
          emit(checks.length > 0 ? [verdicts(checks)] : []);
          checks = [];
          sent = performance.now();
        };
        const outcome = execute(document, (kind, answer) => {
          if (kind === "check") {
            checks.push(JSON.parse(answer) as Verdict);
            // A check may be slow, and says nothing before it begins.
            if (performance.now() - sent > 40) flush();
          } else if (kind === "schedule") flush();
          else {
            if (checks.length > 0) flush();
            if (kind === "out") print("stdout", answer);
            else print("stderr", `warning: ${answer}\n`);
            sent = performance.now();
          }
        });
        flush();
        return outcome.report === null
          ? { status: "ok", items: [] }
          : { status: "error", items: errorItems(outcome) };
      },
      graph: ({ document }) => {
        const outcome = execute(document, () => {});
        const items = graphItems(engine.graph(), outcome);
        return outcome.report === null
          ? { status: "ok", items }
          : { status: "error", items: [...items, ...errorItems(outcome)] };
      },
    },
  };
}

serve(start());
