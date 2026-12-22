/**
 * The run worker of the ARM package: assembles the program with LLVM
 * (assembler.ts) and runs it in ASim's simulator (machine.ts). Several documents
 * may share this worker and run at once: each run has a machine of its own.
 *
 * - `run` streams what the program prints and gives it the reader's input; where
 *   it stopped by a fault is a diagnostic, and what `.mverify` found a verdict.
 * - `registers` and `memory` show the machine the document's last run left. The host asks for
 *   them after `run`, unless the reader stopped that; asked again, or alone, they run the program
 *   themselves, on what its last run was given.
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

/** Gives the lines of `input`, then those of `more`, which it adds to them. */
const reader = (input: string[], more: () => Promise<string | null>) => {
  let next = 0;
  return async () => {
    if (next === input.length) {
      const line = await more();
      if (line === null) return null;
      input.push(line);
    }
    return input[next++] ?? null;
  };
};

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

  /** What a document's last run was given, from the run's start. */
  interface Given {
    text: string;
    /** The whole text of the page's field, or the lines that the reader has typed so far. */
    input: string[];
  }
  /** What that run left. A stopped one leaves nothing. */
  interface Left {
    status: Status;
    /** The errors of a program that did not assemble, or what ran. */
    result: Problem[] | Ran;
    /** The outputs that have shown it. */
    shown: Set<string>;
  }
  /** Both by the document's URI. */
  const given = new Map<string, Given>();
  const left = new Map<string, Left>();

  /** A new run of the document: what an older one leaves, also if it ends later, is forgotten. */
  function begin({ uri, text }: { uri: string; text: string }): Given {
    const mine = { text, input: [] };
    given.set(uri, mine);
    left.delete(uri);
    return mine;
  }

  function keep(uri: string, one: Left) {
    // The newest last.
    left.delete(uri);
    left.set(uri, one);
    for (const old of [...left.keys()].slice(0, -MAX_KEPT)) left.delete(old);
  }

  async function run(
    text: string,
    firstLine: number,
    io: Console,
  ): Promise<{ status: Status; items: Item[]; left?: Left }> {
    const { problems, program } = assembler.assemble(text);
    if (!program) {
      const data = problems.map((problem) => ({ ...problem, source: "llvm" }));
      return {
        status: "error",
        items: [
          ...errors(problems, firstLine),
          { kind: "application/vnd.playground.diagnostics+json", data },
        ],
        left: { status: "error", result: problems, shown: new Set() },
      };
    }
    const machine = machineOf(program);
    const outcome = await execute(machine, io);
    const ran = { program, machine, outcome };
    const told = report(ran, firstLine);
    const status: Status =
      told.status === "ok" && machine.verified.some((v) => v.found !== v.expected)
        ? "error"
        : told.status;
    return {
      status,
      items: [...told.items, ...verdicts(machine)],
      ...(outcome.by === "stopped" ? {} : { left: { status, result: ran, shown: new Set() } }),
    };
  }

  /** Shows the machine after a run of the program: the last one, if `output` has not shown it. */
  async function after(
    output: string,
    { document, firstLine, signal }: ProduceContext,
    show: (ran: Ran) => Item[],
  ): Promise<{ status: Status; items: Item[] }> {
    const { uri, text } = document;
    const known = given.get(uri);
    const mine = known?.text === text ? known : begin(document);
    const kept = left.get(uri);
    let one = kept;
    if (!one || one.shown.has(output)) {
      const read = reader(mine.input, async () => null);
      one = (await run(text, firstLine, { read, write: () => {}, signal })).left;
      // The reader's own run may have begun or ended meanwhile, and has left its own.
      if (one && given.get(uri) === mine && left.get(uri) === kept) keep(uri, one);
    }
    if (!one) return { status: "error", items: [] };
    one.shown.add(output);
    const { status, result } = one;
    return { status, items: Array.isArray(result) ? errors(result, firstLine) : show(result) };
  }

  serve({
    name: "asim",
    outputs: config.outputs,
    produce: {
      run: async (context) => {
        const { document, firstLine, signal } = context;
        const mine = begin(document);
        // The page's text is there at once: also a run that is stopped soon has all of it.
        if (context.stdin)
          for (let line = await context.input(); line !== null; line = await context.input())
            mine.input.push(line);
        const { left: one, ...told } = await run(document.text, firstLine, {
          read: reader(mine.input, () => context.input()),
          write: (printed) => context.emit(printed.map((data) => ({ kind: "text/x-ansi", data }))),
          signal,
        });
        if (one && given.get(document.uri) === mine) keep(document.uri, one);
        return told;
      },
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
