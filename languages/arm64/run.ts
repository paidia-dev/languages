/**
 * The run worker of the ARM package: assembles the program with LLVM
 * (assembler.ts) and runs it in ASim's simulator (machine.ts). Several documents
 * may share this worker and run at once: each run has a machine of its own.
 *
 * - `run` streams what the program prints and gives it the reader's input; where
 *   it stopped by a fault is a diagnostic, and what `.mverify` found a verdict.
 * - `registers` and `memory` show the machine the document's last run left; asked again, or alone,
 *   they run the program themselves (../last-run.ts).
 * - `listing` shows the assembled program; it runs nothing.
 *
 * How a program takes turns with the others and ends is in execute.ts.
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { type ProduceContext, serve } from "@paidia/worker";
import { LastRuns } from "../last-run.ts";
import type { Problem, Program } from "./assembler.ts";
import { type Console, execute, MAX_MS, type Outcome } from "./execute.ts";
import { loadAssembler, loadMachine } from "./load.ts";
import type { Machine } from "./machine.ts";
import { listing, memory, registers } from "./show.ts";

interface Config {
  outputs: OutputDecl[];
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

type Status = "ok" | "error";

const MAX_VERDICTS = 256;

/** A program that ran, and how. */
interface Ran {
  program: Program;
  machine: Machine;
  outcome: Outcome;
}

/** How the program ended. The `id` keeps it apart from what the program wrote to stderr. */
const stderr = (text: string): Item => ({
  kind: "text/x-ansi",
  id: "end",
  data: { stream: "stderr", text: `${text}\n` },
});

/** A line of the document by its number in the reader's code, which starts at `firstLine`. */
const lineName = (line: number, firstLine: number) =>
  line < firstLine ? `line ${line + 1} of the page's setup` : `line ${line - firstLine + 1}`;

/** The errors of a program that did not assemble, as text. */
const errors = (problems: Problem[], firstLine: number): Item[] => [
  stderr(
    problems
      .filter((p) => p.severity === 1)
      .map((p) => `${lineName(p.range.start.line, firstLine)}: ${p.message}`)
      .join("\n"),
  ),
];

/** What to say of how a program ended, and whether that is an error. */
function report(
  { program, machine, outcome }: Ran,
  firstLine: number,
): { status: Status; items: Item[] } {
  const rangeAt = (at: number) => {
    const index = program.code.get(at);
    return index === undefined ? undefined : program.rangeOf(index);
  };
  const line = (at: number) => {
    const range = rangeAt(at);
    return range ? lineName(range.start.line, firstLine) : `address 0x${at.toString(16)}`;
  };
  const ok = (note?: string) => ({
    status: "ok" as const,
    items: note === undefined ? [] : [stderr(note)],
  });
  switch (outcome.by) {
    case "fault": {
      const range = rangeAt(outcome.at);
      return {
        status: "error",
        items: [
          stderr(`${line(outcome.at)}: ${outcome.message}`),
          ...(range
            ? [
                {
                  kind: "application/vnd.playground.diagnostics+json",
                  data: [{ range, severity: 1, source: "asim", message: outcome.message }],
                },
              ]
            : []),
        ],
      };
    }
    case "time":
      return {
        status: "error",
        items: [
          stderr(
            `The program did not end: stopped after ${MAX_MS / 1000} seconds and ${machine.ncycles.toLocaleString("en")} instructions, at ${line(Number(machine.pc))}.`,
          ),
        ],
      };
    case "hlt":
    case "brk":
      return ok(
        outcome.code === 0 && outcome.by === "hlt"
          ? undefined
          : `Stopped by \`${outcome.by} #${outcome.code}\` on ${line(outcome.at)}.`,
      );
    case "exit":
      return outcome.code === 0
        ? ok()
        : { status: "error", items: [stderr(`The program exited with code ${outcome.code}.`)] };
    case "itself":
      return ok(`Stopped: the branch on ${line(outcome.at)} goes to itself.`);
    case "input":
      return ok(`Stopped on ${line(outcome.at)}: it reads on, and the input has ended.`);
    default:
      return ok();
  }
}

/** What `.mverify` found, a verdict a word. */
function verdicts(machine: Machine): Item[] {
  if (machine.verified.length === 0) return [];
  const hex = (value: number) => `0x${value.toString(16)}`;
  return [
    {
      kind: "application/vnd.playground.verdicts+json",
      data: machine.verified.slice(0, MAX_VERDICTS).map(({ address, expected, found }) => {
        const label = machine.labelAt(address);
        const ok = found === expected;
        return {
          name: label ? `${hex(address)} (${label})` : hex(address),
          ok,
          message: ok
            ? hex(expected)
            : Number.isNaN(found)
              ? "is outside the program's memory"
              : `holds ${hex(found)}, not ${hex(expected)}`,
        };
      }),
    },
  ];
}

async function start(config: Config) {
  const assembler = await loadAssembler();
  const machineOf = loadMachine();

  /** What a run leaves: the errors of a program that did not assemble, or what ran. */
  interface Left {
    status: Status;
    result: Problem[] | Ran;
  }
  const runs = new LastRuns<Left>();

  async function run(
    { document: { text }, firstLine, signal }: ProduceContext,
    io: Omit<Console, "signal">,
  ): Promise<{ answer: { status: Status; items: Item[] }; left?: Left }> {
    const { problems, program } = assembler.assemble(text);
    if (!program) {
      const data = problems.map((problem) => ({ ...problem, source: "llvm" }));
      return {
        answer: {
          status: "error",
          items: [
            ...errors(problems, firstLine),
            { kind: "application/vnd.playground.diagnostics+json", data },
          ],
        },
        left: { status: "error", result: problems },
      };
    }
    const machine = machineOf(program);
    const outcome = await execute(machine, { ...io, signal });
    const ran = { program, machine, outcome };
    const told = report(ran, firstLine);
    const status: Status =
      told.status === "ok" && machine.verified.some((v) => v.found !== v.expected)
        ? "error"
        : told.status;
    return {
      answer: { status, items: [...told.items, ...verdicts(machine)] },
      ...(outcome.by === "stopped" ? {} : { left: { status, result: ran } }),
    };
  }

  /** Shows the machine after a run of the program: the last one, if `output` has not shown it. */
  async function after(
    output: string,
    context: ProduceContext,
    show: (ran: Ran) => Item[],
  ): Promise<{ status: Status; items: Item[] }> {
    const left = await runs.after(output, context, (_, read) =>
      run(context, { read, write: () => {} }),
    );
    if (!left) return { status: "error", items: [] };
    const { status, result } = left;
    return {
      status,
      items: Array.isArray(result) ? errors(result, context.firstLine) : show(result),
    };
  }

  serve({
    name: "asim",
    outputs: config.outputs,
    produce: {
      run: (context) =>
        runs.run(context, (_, read) =>
          run(context, {
            read,
            write: (printed) =>
              context.emit(printed.map((data) => ({ kind: "text/x-ansi", data }))),
          }),
        ),
      registers: (context) =>
        after("registers", context, ({ machine }) => registers(machine, context.document.text)),
      memory: (context) => after("memory", context, ({ machine }) => memory(machine)),
      listing: ({ document, firstLine }) => {
        const { problems, program } = assembler.assemble(document.text);
        return program
          ? { status: "ok", items: listing(program, document.text) }
          : { status: "error", items: errors(problems, firstLine) };
      },
    },
  });
}

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<Config>)
    .then(start),
);
