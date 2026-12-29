/**
 * The run worker of the two x86-64 packages: assembles the program (nasm.ts or
 * gnu.ts) and runs it in Blink (machine.ts). Several documents may share this
 * worker and run at once: each run has a machine of its own.
 *
 * - `run` streams what the program prints and gives it the reader's input; where
 *   it stopped by a fault is a diagnostic, and so is a warning of the assembler.
 * - `check` compares what the program left with the page's tests (../expectations.ts).
 * - `registers` and `memory` show the machine the document's last run left; asked again, or alone,
 *   they run the program themselves (../last-run.ts).
 * - `steps` runs the program again, an instruction at a time, and shows the machine after each (steps.ts).
 * - `listing` shows the assembled program; it runs nothing.
 *
 * How a program takes turns with the others and ends is in execute.ts.
 */
import type { Item } from "@paidia/protocol";
import { type ProduceContext, serve, type Server, type TextDocument } from "@paidia/worker";
import { lineName, warnings } from "../assembled.ts";
import { check, type State } from "../expectations.ts";
import { endedWith, NO_INSTRUCTION } from "../ended.ts";
import { LastRuns, type Read } from "../last-run.ts";
import { type Console, execute, MAX_MS, type Outcome } from "./execute.ts";
import { faultOf, isBreakpoint } from "./faults.ts";
import { type Config, loadAssembler, loadConfig, loadMachine } from "./load.ts";
import type { Machine } from "./machine.ts";
import type { Problem, Program, Syntax } from "./program.ts";
import { listing, memory, registers } from "./show.ts";
import { state } from "./state.ts";
import { watch } from "./steps.ts";

type Status = "ok" | "error";
interface Result {
  status: Status;
  items: Item[];
}

/** What this worker says of a run. The `id` keeps it apart from what the program wrote to stderr. */
const stderr = (text: string, id: "end" | "warning" = "end"): Item => ({
  kind: "text/x-ansi",
  id,
  data: { stream: "stderr", text: `${text}\n` },
});
const diagnostics = (data: (Problem & { source: string })[]): Item => ({
  kind: "application/vnd.playground.diagnostics+json",
  data,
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

/** The line of the instruction at an address, in words. */
const lineAt =
  ({ code }: Program, firstLine: number) =>
  (at: number): string => {
    const range = code.get(at);
    return range ? lineName(range.start.line, firstLine) : `address 0x${at.toString(16)}`;
  };

const FLAGLESS =
  "The flags for what happened in floating point, such as a rounded result, are not kept here: they are always 0";

/** What to say of how a program ended, and whether that is an error. */
function report(
  outcome: Outcome,
  program: Program,
  machine: Machine,
  syntax: Syntax,
  firstLine: number,
): Result {
  const line = lineAt(program, firstLine);
  const mark = (at: number, severity: 1 | 2, message: string): Item[] => {
    const range = program.code.get(at);
    return range ? [diagnostics([{ range, severity, source: "blink", message }])] : [];
  };
  const warned =
    machine.flagless > 0
      ? [
          stderr(`${line(machine.flagless)}: ${FLAGLESS}`, "warning"),
          ...mark(machine.flagless, 2, FLAGLESS),
        ]
      : [];
  const count = `${machine.count.toLocaleString("en")} instructions`;
  if (outcome.by === "stopped") return { status: "ok", items: [] };
  if (outcome.by === "time")
    return {
      status: "error",
      items: [
        ...warned,
        stderr(
          `The program did not end: stopped after ${MAX_MS / 1000} seconds and ${count}, at ${line(machine.ip)}.`,
        ),
      ],
    };
  if (outcome.by === "output")
    return {
      status: "error",
      items: [
        ...warned,
        stderr(
          `The program printed more than the page takes: stopped after ${count}, at ${line(machine.ip)}. The last it printed is not shown.`,
        ),
      ],
    };
  const fault = faultOf(outcome, program, machine, syntax);
  if (fault)
    return {
      status: "error",
      items: [
        ...warned,
        stderr(`${line(fault.at)}: ${fault.message}`),
        ...mark(fault.at, 1, fault.message),
      ],
    };
  if (outcome.by === "exit" && outcome.status !== 0)
    return {
      status: "error",
      items: [...warned, stderr(endedWith(outcome.status))],
    };
  return {
    status: "ok",
    items: [
      ...warned,
      ...(isBreakpoint(outcome) && "at" in outcome
        ? [stderr(`Stopped at the breakpoint on ${line(outcome.at)}.`)]
        : []),
    ],
  };
}

/** What a run leaves: what each output shows of it. */
type Left = Record<"registers" | "memory", Result>;

async function start({ syntax }: Config): Promise<Server> {
  const source = syntax === "nasm" ? "nasm" : "llvm";
  const [assembler, make] = await Promise.all([loadAssembler(syntax), loadMachine()]);

  const runs = new LastRuns<Left>();

  async function run(
    { text, firstLine }: TextDocument,
    args: string[],
    io: Console,
    /** Gets the warnings before the program runs. */
    warn: (items: Item[]) => void = () => {},
    /** For a check: gets what a program that ended by itself left. */
    ended?: (left: (output: string) => State) => void,
  ): Promise<{ answer: Result; left?: Left }> {
    const { problems, program } = await assembler.assemble(text);
    if (!program) {
      const failed: Result = { status: "error", items: errors(problems, firstLine) };
      return {
        answer: {
          status: "error",
          items: [...failed.items, diagnostics(problems.map((p) => ({ ...p, source })))],
        },
        left: { registers: failed, memory: failed },
      };
    }
    warn(warnings(problems, source, firstLine));
    if (!program.sections.some((s) => s.code)) {
      const nothing: Result = { status: "ok", items: [stderr(NO_INSTRUCTION)] };
      return { answer: nothing, left: { registers: nothing, memory: nothing } };
    }
    const machine = await make(program, args);
    const outcome = await execute(machine, io);
    const { by } = outcome;
    const isCut = by === "time" || by === "output" || by === "stopped";
    if (ended && !isCut && !faultOf(outcome, program, machine, syntax))
      ended((output) => state(program, machine, output, by === "exit" ? outcome.status : 0));
    const answer = report(outcome, program, machine, syntax, firstLine);
    if (by === "stopped") return { answer };
    const { status } = answer;
    const setup = [...program.code.values()].some((r) => r.start.line < firstLine);
    return {
      answer,
      left: {
        registers: { status, items: registers(machine, text, syntax, setup) },
        memory: { status, items: memory(machine, program, setup) },
      },
    };
  }

  /** Shows the machine after a run of the program: the last one, if `output` has not shown it. */
  async function after(output: keyof Left, context: ProduceContext): Promise<Result> {
    const { document, signal } = context;
    const left = await runs.after(output, context, ({ argv }, read) =>
      run(document, argv, { read, print: () => {}, signal }),
    );
    return left?.[output] ?? { status: "error", items: [] };
  }

  async function steps({ document, signal, host }: ProduceContext, args: string[], read: Read) {
    const { text, firstLine } = document;
    const { problems, program } = await assembler.assemble(text);
    if (!program) return { status: "error" as const, items: errors(problems, firstLine) };
    if (!program.sections.some((s) => s.code))
      return { status: "ok" as const, items: [stderr(NO_INSTRUCTION)] };
    const machine = await make(program, args);
    const { steps, outcome } = await watch(
      { machine, program, text, syntax },
      { read, signal },
      lineAt(program, firstLine),
      firstLine,
    );
    if (outcome.by === "stopped")
      return { status: "ok" as const, items: steps?.items(true, host.kinds) ?? [] };
    const { status, items } = report(outcome, program, machine, syntax, firstLine);
    if (!steps) return { status, items };
    steps.end(items);
    return { status, items: steps.items(false, host.kinds) };
  }

  return {
    name: "blink",
    sideBySide: ["run", "check", "registers", "memory", "steps", "listing"],
    produce: {
      run: (context) =>
        runs.run(context, ({ argv }, read) =>
          run(
            context.document,
            argv,
            { read, print: context.print, signal: context.signal },
            context.emit,
          ),
        ),
      check: (context) =>
        check(context, async () => {
          let output = "";
          let state: State | undefined;
          const { answer } = await run(
            context.document,
            [],
            {
              read: async () => null,
              print: (stream, text) => {
                if (stream === "stdout") output += text;
              },
              signal: context.signal,
            },
            undefined,
            (left) => {
              state = left(output);
            },
          );
          return { items: answer.items, ...(state ? { state } : {}) };
        }),
      registers: (context) => after("registers", context),
      memory: (context) => after("memory", context),
      steps: (context) => runs.again(context, ({ argv }, read) => steps(context, argv, read)),
      listing: async ({ document }) => {
        const { problems, program } = await assembler.assemble(document.text);
        return program
          ? { status: "ok", items: listing(program, document.text, syntax, document.firstLine) }
          : { status: "error", items: errors(problems, document.firstLine) };
      },
    },
  };
}

serve(loadConfig().then(start));
