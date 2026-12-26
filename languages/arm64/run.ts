/**
 * The run worker of the ARM package: assembles the program with LLVM
 * (assembler.ts) and runs it in ASim's simulator (machine.ts). Several documents
 * may share this worker and run at once: each run has a machine of its own.
 *
 * - `run` streams what the program prints and gives it the reader's input; where
 *   it stopped by a fault is a diagnostic, and what `.mverify` found a verdict.
 * - `check` compares what the program left with the page's tests (../expectations.ts).
 * - `registers` and `memory` show the machine the document's last run left; asked again, or alone,
 *   they run the program themselves (../last-run.ts).
 * - `steps` runs the program again, an instruction at a time, and shows what each did (steps.ts).
 * - `listing` shows the assembled program; it runs nothing.
 *
 * How a program takes turns with the others and ends is in execute.ts.
 */
import type { Item } from "@paidia/protocol";
import { type ProduceContext, serve, type Server } from "@paidia/worker";
import { lineName, warnings } from "../assembled.ts";
import { check } from "../expectations.ts";
import { endedWith, NO_INSTRUCTION } from "../ended.ts";
import { LastRuns } from "../last-run.ts";
import type { Problem, Program } from "./assembler.ts";
import { type Console, execute, MAX_MS, type Outcome } from "./execute.ts";
import { loadAssembler, loadMachine } from "./load.ts";
import type { Machine } from "./machine.ts";
import { listing, memory, registers } from "./show.ts";
import { watch } from "./steps.ts";
import { state } from "./state.ts";

type Status = "ok" | "error";

const MAX_VERDICTS = 256;

/** A program that ran, and how. */
interface Ran {
  program: Program;
  machine: Machine;
  outcome: Outcome | { by: "nothing" };
}

/** How the program ended. The `id` keeps it apart from what the program wrote to stderr. */
const stderr = (text: string): Item => ({
  kind: "text/x-ansi",
  id: "end",
  data: { stream: "stderr", text: `${text}\n` },
});

/** The errors of a program that did not assemble, as text. */
const errors = (problems: Problem[], firstLine: number): Item[] => [
  stderr(
    problems
      .filter((p) => p.severity === 1)
      .map((p) => `${lineName(p.range.start.line, firstLine)}: ${p.message}`)
      .join("\n"),
  ),
];

/** The line of an instruction, in words. */
function lineAt(program: Program, at: number, firstLine: number): string {
  const index = program.code.get(at);
  return index === undefined
    ? `address 0x${at.toString(16)}`
    : lineName(program.rangeOf(index).start.line, firstLine);
}

/** What to say of how a program ended, and whether that is an error. */
function report(
  { program, machine, outcome }: Ran,
  firstLine: number,
): { status: Status; items: Item[] } {
  const rangeAt = (at: number) => {
    const index = program.code.get(at);
    return index === undefined ? undefined : program.rangeOf(index);
  };
  const line = (at: number) => lineAt(program, at, firstLine);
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
        : { status: "error", items: [stderr(endedWith(outcome.code))] };
    case "nothing":
      return ok(NO_INSTRUCTION);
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

async function start(): Promise<Server> {
  const assembler = await loadAssembler();
  const machineOf = loadMachine();

  /** What a run leaves: the errors of a program that did not assemble, or what ran. */
  interface Left {
    status: Status;
    result: Problem[] | Ran;
  }
  const runs = new LastRuns<Left>();

  async function run(
    { document: { text, firstLine }, signal }: ProduceContext,
    io: Omit<Console, "signal">,
    /** Gets the warnings before the program runs. */
    warn: (items: Item[]) => void = () => {},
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
    warn(warnings(problems, "llvm", firstLine));
    const outcome: Ran["outcome"] =
      program.code.size === 0 ? { by: "nothing" } : await execute(machine, { ...io, signal });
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
      items: Array.isArray(result) ? errors(result, context.document.firstLine) : show(result),
    };
  }

  function steps(context: ProduceContext) {
    const { document, signal } = context;
    const { text, firstLine } = document;
    const { problems, program } = assembler.assemble(text);
    if (!program) return { status: "error" as const, items: errors(problems, firstLine) };
    const machine = machineOf(program);
    return runs.again(context, async (_, read) => {
      if (program.code.size === 0)
        return report({ program, machine, outcome: { by: "nothing" } }, firstLine);
      const line = (at: number) => lineAt(program, at, firstLine);
      const { steps, outcome } = await watch(
        { machine, program, text },
        { read, signal },
        line,
        firstLine,
      );
      if (!outcome) return { status: "ok" as const, items: steps.items(true) };
      const { status, items } = report({ program, machine, outcome }, firstLine);
      steps.end(items);
      return { status, items: steps.items(false) };
    });
  }

  return {
    name: "asim",
    sideBySide: ["run", "check", "registers", "memory", "steps", "listing"],
    produce: {
      run: (context) =>
        runs.run(context, (_, read) =>
          run(
            context,
            {
              read,
              write: (printed) =>
                context.emit(printed.map((data) => ({ kind: "text/x-ansi", data }))),
            },
            context.emit,
          ),
        ),
      check: (context) =>
        check(context, async () => {
          let output = "";
          const { answer, left } = await run(context, {
            read: async () => null,
            write: (printed) => {
              for (const { stream, text } of printed) if (stream === "stdout") output += text;
            },
          });
          const { items } = answer;
          const ran = left?.result;
          if (!ran || Array.isArray(ran) || ran.outcome.by === "fault" || ran.outcome.by === "time")
            return { items };
          const { program, machine, outcome } = ran;
          const exit = outcome.by === "exit" ? outcome.code : 0;
          return { items, state: state(program, machine, output, exit) };
        }),
      registers: (context) =>
        after("registers", context, ({ machine }) => registers(machine, context.document.text)),
      memory: (context) => after("memory", context, ({ machine }) => memory(machine)),
      steps,
      listing: ({ document: { text, firstLine } }) => {
        const { problems, program } = assembler.assemble(text);
        return program
          ? { status: "ok", items: listing(program, text) }
          : { status: "error", items: errors(problems, firstLine) };
      },
    },
  };
}

serve(start());
