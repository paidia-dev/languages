/**
 * The run worker of the two x86-64 packages: assembles the program (nasm.ts or
 * gnu.ts) and runs it in Blink (machine.ts). Several documents may share this
 * worker and run at once: each run has a machine of its own.
 *
 * - `run` streams what the program prints and gives it the reader's input; where
 *   it stopped by a fault is a diagnostic.
 * - `registers` and `memory` show the machine as the document's last run left it. The host asks
 *   for them after `run`; asked again, or alone, they run the program themselves, with the
 *   input and the arguments of its last run.
 * - `listing` shows the assembled program; it runs nothing.
 *
 * How a program takes turns with the others and ends is in execute.ts.
 */
import type { Item } from "@paidia/protocol";
import { type ProduceContext, serve } from "@paidia/worker";
import { printer } from "../print.ts";
import { type Console, execute, MAX_MS, type Outcome } from "./execute.ts";
import { faultOf, isBreakpoint } from "./faults.ts";
import { type Config, loadAssembler, loadConfig, loadMachine } from "./load.ts";
import type { Machine } from "./machine.ts";
import type { Problem, Program, Syntax } from "./program.ts";
import { listing, memory, registers } from "./show.ts";

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;

type Status = "ok" | "error";
interface Result {
  status: Status;
  items: Item[];
}

/** The documents whose last run is kept. */
const MAX_KEPT = 8;

const stderr = (text: string): Item => ({
  kind: "text/x-ansi",
  data: { stream: "stderr", text: `${text}\n` },
});
const diagnostics = (data: (Problem & { source: string })[]): Item => ({
  kind: "application/vnd.playground.diagnostics+json",
  data,
});

/** A line of the document by its number in the reader's code, which starts at `firstLine`. */
const lineName = (line: number, firstLine: number) =>
  line < firstLine ? `line ${line + 1} of the page's setup` : `line ${line - firstLine + 1}`;

/**
 * What reads the program's next line. Text in the page's input field is the whole input; without
 * any, the reader is asked while the program runs (`ctx.input` alone would ask in both cases).
 */
function reader({ stdin, input }: ProduceContext): () => Promise<string | null> {
  if (!stdin) return () => input();
  const lines = stdin.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  return async () => lines.shift() ?? null;
}

/** The errors of a program that did not assemble, as text. */
const errors = (problems: Problem[], firstLine: number): Item[] => [
  stderr(
    problems
      .filter((p) => p.severity === 1)
      .map((p) => `${lineName(p.range.start.line, firstLine)}: ${p.message}`)
      .join("\n"),
  ),
];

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
  const line = (at: number) => {
    const range = program.code.get(at);
    return range ? lineName(range.start.line, firstLine) : `address 0x${at.toString(16)}`;
  };
  const mark = (at: number, severity: 1 | 2, message: string): Item[] => {
    const range = program.code.get(at);
    return range ? [diagnostics([{ range, severity, source: "blink", message }])] : [];
  };
  const warned =
    machine.flagless > 0
      ? [stderr(`${line(machine.flagless)}: ${FLAGLESS}`), ...mark(machine.flagless, 2, FLAGLESS)]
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
          `\nThe program printed more than the page takes: stopped after ${count}, at ${line(machine.ip)}. The last it printed is not shown.`,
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
      items: [...warned, stderr(`The program exited with status ${outcome.status}.`)],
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

/** The last run of a document, and what the machine showed at its end. */
interface Last {
  text: string;
  input: string[];
  args: string[];
  shown: Set<string>;
  results: Record<"registers" | "memory", Result>;
}

async function start({ syntax, outputs }: Config) {
  const source = syntax === "nasm" ? "nasm" : "llvm";
  const [assembler, make] = await Promise.all([loadAssembler(syntax), loadMachine()]);

  /** By the document's URI, the newest last. */
  const last = new Map<string, Last>();
  /** By the document's URI, the run that began last: an older one that ends later is forgotten. */
  const newest = new Map<string, symbol>();

  async function run(
    { uri, text }: { uri: string; text: string },
    firstLine: number,
    args: string[],
    io: Console,
  ): Promise<Result> {
    const me = Symbol();
    newest.set(uri, me);
    last.delete(uri);
    const input: string[] = [];
    const keep = (results: Last["results"]) => {
      if (newest.get(uri) !== me) return;
      last.set(uri, { text, input, args, results, shown: new Set() });
      const [oldest] = last.keys();
      if (last.size > MAX_KEPT && oldest !== undefined) last.delete(oldest);
    };

    const { problems, program } = await assembler.assemble(text);
    if (!program) {
      const failed: Result = { status: "error", items: errors(problems, firstLine) };
      keep({ registers: failed, memory: failed });
      return {
        status: "error",
        items: [...failed.items, diagnostics(problems.map((p) => ({ ...p, source })))],
      };
    }
    const machine = await make(program, args);
    const outcome = await execute(machine, {
      ...io,
      read: async () => {
        const line = await io.read();
        if (line !== null) input.push(line);
        return line;
      },
    });
    const told = report(outcome, program, machine, syntax, firstLine);
    if (outcome.by !== "stopped") {
      const { status } = told;
      const setup = [...program.code.values()].some((r) => r.start.line < firstLine);
      keep({
        registers: { status, items: registers(machine, text, syntax, setup) },
        memory: { status, items: memory(machine, program, setup) },
      });
    }
    return told;
  }

  /** Shows the machine after a run of the program: the last one, if `output` has not shown it. */
  async function after(
    output: keyof Last["results"],
    { document, firstLine, signal }: ProduceContext,
  ): Promise<Result> {
    let kept = last.get(document.uri);
    if (kept?.text !== document.text || kept.shown.has(output)) {
      const same = kept?.text === document.text ? kept : undefined;
      const again = [...(same?.input ?? [])];
      await run(document, firstLine, same?.args ?? [], {
        read: async () => again.shift() ?? null,
        print: () => {},
        flush: () => {},
        signal,
      });
      kept = last.get(document.uri);
    }
    if (!kept) return { status: "error", items: [] };
    kept.shown.add(output);
    return kept.results[output];
  }

  serve({
    name: "blink",
    outputs,
    produce: {
      run: (context) =>
        run(context.document, context.firstLine, context.argv ?? [], {
          read: reader(context),
          ...printer(context.emit),
          signal: context.signal,
        }),
      registers: (context) => after("registers", context),
      memory: (context) => after("memory", context),
      listing: async ({ document, firstLine }) => {
        const { problems, program } = await assembler.assemble(document.text);
        return program
          ? { status: "ok", items: listing(program, document.text, syntax, firstLine) }
          : { status: "error", items: errors(problems, firstLine) };
      },
    },
  });
}

world.starting(loadConfig().then(start));
