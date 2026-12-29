/**
 * The run worker of the RISC-V and the MIPS package: assembles the program with the simulator's
 * own assembler and runs it there. A simulator holds a single program (simulator.ts). Several
 * documents may share this worker and run at once, each then in a simulator of its own. Runs one
 * after the other have the same one, which the engine has optimized: what is kept of a run is read
 * from it at the run's end.
 *
 * - `run` streams what the program prints and gives it the reader's input; where a fault stopped
 *   it is a diagnostic.
 * - `check` compares what the program left with the page's tests (../expectations.ts).
 * - `registers` and `memory` show what the document's last run left; asked again, or alone, they run
 *   the program themselves (../last-run.ts), and also say what ended it.
 * - `steps` runs the program again, an instruction at a time, and shows the machine after each (steps.ts).
 * - `listing` shows the encoded program; it runs nothing.
 *
 * How a program takes turns with the others and ends is in execute.ts.
 */
import type { Item } from "@paidia/protocol";
import { type ProduceContext, serve, type Server } from "@paidia/worker";
import { check, type State } from "../expectations.ts";
import { LastRuns } from "../last-run.ts";
import { assemble, data } from "./assemble.ts";
import type { Dialect } from "./dialect.ts";
import { DIALECTS } from "./dialects.ts";
import type { Console } from "./execute.ts";
import { memory } from "./memory.ts";
import { failed } from "./messages.ts";
import { errors, report, run as runProgram, type Status } from "./program.ts";
import { included, listing, registers } from "./show.ts";
import { load, type Simulator } from "./simulator.ts";
import { steps } from "./steps.ts";
import { state } from "./state.ts";

interface Config {
  dialect: Dialect["id"];
}

/** The text among `items`: a diagnostic belongs to `run`. */
const words = (items: Item[]) => items.filter(({ kind }) => kind === "text/x-ansi");

function start(config: Config): Server {
  const dialect = DIALECTS[config.dialect];
  const fresh = load();
  /** The simulator that no run is in, if there is one. */
  let idle: Simulator | undefined;

  interface Left {
    status: Status;
    /** The errors of a program that did not assemble, or what is said of its end where `run` did not. */
    end: Item[];
    registers: Item[];
    memory(): Item[];
  }
  const runs = new LastRuns<Left>();

  async function run(
    { document: { text, firstLine }, signal }: ProduceContext,
    argv: string[],
    io: Omit<Console, "signal">,
    /** Gets what a program that ended by itself left, before its simulator has another one. */
    ended: (left: (output: string) => State) => void = () => {},
  ): Promise<{ answer: { status: Status; items: Item[] }; left?: Left }> {
    const simulator = idle ?? fresh();
    idle = undefined;
    const result = await runProgram(simulator, dialect, text, argv, { ...io, signal });
    if (Array.isArray(result)) {
      idle = simulator;
      const status = "error";
      const end = errors(result, firstLine);
      const problems = {
        kind: "application/vnd.playground.diagnostics+json",
        data: result.map((problem) => ({ ...problem, source: dialect.tool })),
      };
      return {
        answer: { status, items: [...end, problems] },
        left: { status, end, registers: [], memory: () => [] },
      };
    }
    const { program, outcome } = result;
    const answer = report(result, dialect, text, firstLine);
    const leave = (): Left => {
      const setup = included(program, firstLine);
      const written = memory(result);
      return {
        status: answer.status,
        end: [],
        registers: [...registers(result, dialect, text, firstLine), ...setup],
        memory: () => [...written(), ...setup],
      };
    };
    const { by } = outcome;
    if (by !== "fault" && by !== "time" && by !== "stopped")
      ended((output) => state(program, dialect, text, output, by === "exit" ? outcome.code : 0));
    const left = signal.aborted ? {} : { left: leave() };
    // One that failed itself is given up.
    if (outcome.by !== "fault" || !failed(outcome.message)) idle = simulator;
    return { answer, ...left };
  }

  /** Shows what a run of the program left. */
  async function after(
    output: string,
    context: ProduceContext,
    show: (left: Left) => Item[],
  ): Promise<{ status: Status; items: Item[] }> {
    const last = await runs.after(output, context, async ({ argv }, read) => {
      const { answer, left } = await run(context, argv, { read, write: () => {} });
      return left ? { left: { ...left, end: words(answer.items) } } : {};
    });
    if (!last) return { status: "error", items: [] };
    return { status: last.status, items: [...last.end, ...show(last)] };
  }

  return {
    name: dialect.tool,
    sideBySide: ["run", "check", "registers", "memory", "steps", "listing"],
    produce: {
      run: (context) =>
        runs.run(context, ({ argv }, read) => run(context, argv, { read, write: context.print })),
      check: (context) =>
        check(context, async () => {
          let output = "";
          let state: State | undefined;
          const { answer } = await run(
            context,
            [],
            {
              read: async () => null,
              write: (stream, text) => {
                if (stream === "stdout") output += text;
              },
            },
            (left) => {
              state = left(output);
            },
          );
          return { items: answer.items, ...(state ? { state } : {}) };
        }),
      registers: (context) => after("registers", context, (left) => left.registers),
      memory: (context) => after("memory", context, (left) => left.memory()),
      steps: (context) =>
        runs.again(context, async ({ argv }, read) => {
          const { document, signal, host } = context;
          const simulator = idle ?? fresh();
          idle = undefined;
          const { message, ...answer } = await steps(
            simulator,
            { dialect, ...document },
            argv,
            { read, signal },
            host.kinds,
          );
          if (message === undefined || !failed(message)) idle = simulator;
          return answer;
        }),
      listing: ({ document: { text, firstLine } }) => {
        // It runs nothing, and is done with it at once.
        idle ??= fresh();
        const setup = text.split("\n").slice(0, firstLine).join("\n");
        const hidden = setup === "" ? new Set<number>() : data(idle, dialect, setup);
        const { problems, program } = assemble(idle, dialect, text);
        return program
          ? { status: "ok", items: listing(program, dialect, text, firstLine, hidden) }
          : { status: "error", items: errors(problems, firstLine) };
      },
    },
  };
}

serve(
  fetch("config.json")
    .then((response) => response.json() as Promise<Config>)
    .then(start),
);
