/**
 * The run worker of the RISC-V and the MIPS package: assembles the program with the simulator's
 * own assembler and runs it there. Several documents may share this worker and run at once: each
 * run has a simulator of its own, since one holds a single program (simulator.ts).
 *
 * - `run` streams what the program prints and gives it the reader's input; where a fault stopped
 *   it is a diagnostic.
 * - `registers` and `memory` show what the document's last run left; asked again, or alone, they run
 *   the program themselves (../last-run.ts), and also say what ended it.
 * - `listing` shows the encoded program; it runs nothing.
 *
 * How a program takes turns with the others and ends is in execute.ts.
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { type ProduceContext, serve } from "@paidia/worker";
import { LastRuns } from "../last-run.ts";
import { assemble, data, type Problem } from "./assemble.ts";
import type { Dialect } from "./dialect.ts";
import { DIALECTS } from "./dialects.ts";
import type { Console } from "./execute.ts";
import { memory } from "./memory.ts";
import { errors, type Ran, report, run as runProgram, type Status } from "./program.ts";
import { included, listing, registers } from "./show.ts";
import { load, type Simulator } from "./simulator.ts";

interface Config {
  dialect: Dialect["id"];
  outputs: OutputDecl[];
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

/** The text among `items`: a diagnostic belongs to `run`. */
const words = (items: Item[]) => items.filter(({ kind }) => kind === "text/x-ansi");

function start(config: Config) {
  const dialect = DIALECTS[config.dialect];
  const fresh = load();
  /** For the listing, which runs nothing. */
  let assembler: Simulator | undefined;

  interface Left {
    status: Status;
    /** The errors of a program that did not assemble, or what ran. */
    result: Problem[] | Ran;
    /** What is said of its end, where `run` did not say it. */
    end: Item[];
  }
  const runs = new LastRuns<Left>();

  async function run(
    { document: { text }, firstLine, signal }: ProduceContext,
    argv: string[],
    io: Omit<Console, "signal">,
  ): Promise<{ answer: { status: Status; items: Item[] }; left?: Left }> {
    const result = await runProgram(fresh(), dialect, text, argv, { ...io, signal });
    const answer = Array.isArray(result)
      ? {
          status: "error" as const,
          items: [
            ...errors(result, firstLine),
            {
              kind: "application/vnd.playground.diagnostics+json",
              data: result.map((problem) => ({ ...problem, source: dialect.tool })),
            },
          ],
        }
      : report(result, dialect, text, firstLine);
    if (signal.aborted) return { answer };
    return { answer, left: { status: answer.status, result, end: [] } };
  }

  /** Shows what a run of the program left. */
  async function after(
    output: string,
    context: ProduceContext,
    show: (ran: Ran) => Item[],
  ): Promise<{ status: Status; items: Item[] }> {
    const { firstLine } = context;
    const last = await runs.after(output, context, async ({ argv }, read) => {
      const { answer, left } = await run(context, argv, { read, write: () => {} });
      return left ? { left: { ...left, end: words(answer.items) } } : {};
    });
    if (!last) return { status: "error", items: [] };
    const { status, result, end } = last;
    return {
      status,
      items: Array.isArray(result)
        ? errors(result, firstLine)
        : [...end, ...show(result), ...included(result.program, firstLine)],
    };
  }

  serve({
    name: dialect.tool,
    outputs: config.outputs,
    produce: {
      run: (context) =>
        runs.run(context, ({ argv }, read) => run(context, argv, { read, write: context.print })),
      registers: (context) =>
        after("registers", context, ({ program, before }) =>
          registers(program, dialect, before, context.document.text, context.firstLine),
        ),
      memory: (context) =>
        after("memory", context, ({ program, written }) => memory(program, written)),
      listing: ({ document, firstLine }) => {
        assembler ??= fresh();
        const { text } = document;
        const setup = text.split("\n").slice(0, firstLine).join("\n");
        const hidden = setup === "" ? new Set<number>() : data(assembler, dialect, setup);
        const { problems, program } = assemble(assembler, dialect, text);
        return program
          ? { status: "ok", items: listing(program, dialect, text, firstLine, hidden) }
          : { status: "error", items: errors(problems, firstLine) };
      },
    },
  });
}

world.starting(
  fetch("config.json")
    .then((response) => response.json() as Promise<Config>)
    .then(start),
);
