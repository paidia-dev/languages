/**
 * The run worker of the ARM package: assembles the program with LLVM
 * (assembler.ts) and runs it in ASim's simulator (machine.ts). Several documents
 * may share this worker and run at once: each run has a machine of its own.
 *
 * - `run` streams what the program prints and gives it the reader's input; where
 *   it stopped by a fault is a diagnostic, and what `.mverify` found a verdict.
 * - `registers` and `memory` show the machine the document's last run left. The host asks for
 *   them after `run`; asked again, or alone, they run the program themselves,
 *   with the input of its last run.
 * - `listing` shows the assembled program; it runs nothing.
 *
 * How a program takes turns with the others and ends is in execute.ts.
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { type ProduceContext, serve } from "@paidia/worker";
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
/** The documents whose machine is kept after their last run. */
const MAX_KEPT = 4;

/** A program that ran, and how. */
interface Ran {
  program: Program;
  machine: Machine;
  outcome: Outcome;
}

const stderr = (text: string): Item => ({
  kind: "text/x-ansi",
  data: { stream: "stderr", text: `${text}\n` },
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

  /** The last run of a document: its text, its input, and the outputs that have shown it. */
  interface Last {
    text: string;
    input: string[];
    status: Status;
    /** The errors of a program that did not assemble, or what ran; absent once others took its place. */
    result?: Problem[] | Ran;
    shown: Set<string>;
  }
  /** By the document's URI, the newest last. */
  const last = new Map<string, Last>();
  /** By the document's URI, the run that began last: an older one that ends later is forgotten. */
  const newest = new Map<string, symbol>();

  async function run({ uri, text }: { uri: string; text: string }, firstLine: number, io: Console) {
    const me = Symbol();
    newest.set(uri, me);
    last.delete(uri);
    const keep = (one: Omit<Last, "shown">) => {
      if (newest.get(uri) !== me) return;
      last.set(uri, { ...one, shown: new Set() });
      for (const old of [...last.values()].slice(0, -MAX_KEPT)) delete old.result;
    };

    const { problems, program } = assembler.assemble(text);
    if (!program) {
      keep({ text, input: [], status: "error", result: problems });
      const data = problems.map((problem) => ({ ...problem, source: "llvm" }));
      return {
        status: "error" as const,
        items: [
          ...errors(problems, firstLine),
          { kind: "application/vnd.playground.diagnostics+json", data },
        ],
      };
    }
    const machine = machineOf(program);
    const input: string[] = [];
    const outcome = await execute(machine, {
      write: io.write,
      signal: io.signal,
      read: async () => {
        const line = await io.read();
        if (line !== null) input.push(line);
        return line;
      },
    });
    const ran = { program, machine, outcome };
    const told = report(ran, firstLine);
    const status: Status =
      told.status === "ok" && machine.verified.some((v) => v.found !== v.expected)
        ? "error"
        : told.status;
    if (outcome.by !== "stopped") keep({ text, input, status, result: ran });
    return { status, items: [...told.items, ...verdicts(machine)] };
  }

  /** Shows the machine after a run of the program: the last one, if `output` has not shown it. */
  async function after(
    output: string,
    { document, firstLine, signal }: ProduceContext,
    show: (ran: Ran) => Item[],
  ): Promise<{ status: Status; items: Item[] }> {
    let kept = last.get(document.uri);
    if (kept?.text !== document.text || !kept.result || kept.shown.has(output)) {
      const again = kept?.text === document.text ? [...kept.input] : [];
      await run(document, firstLine, {
        read: async () => again.shift() ?? null,
        write: () => {},
        signal,
      });
      kept = last.get(document.uri);
    }
    if (!kept?.result) return { status: "error", items: [] };
    kept.shown.add(output);
    const { status, result } = kept;
    return { status, items: Array.isArray(result) ? errors(result, firstLine) : show(result) };
  }

  serve({
    name: "asim",
    outputs: config.outputs,
    produce: {
      run: (context) =>
        run(context.document, context.firstLine, {
          read: reader(context),
          write: (printed) => context.emit(printed.map((data) => ({ kind: "text/x-ansi", data }))),
          signal: context.signal,
        }),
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
