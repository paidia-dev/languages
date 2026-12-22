/**
 * The run worker of the RISC-V and the MIPS package: assembles the program with the simulator's
 * own assembler and runs it there. Several documents may share this worker and run at once: each
 * run has a simulator of its own, since one holds a single program (simulator.ts).
 *
 * - `run` streams what the program prints and gives it the reader's input; where a fault stopped
 *   it is a diagnostic.
 * - `registers` and `memory` show what the document's last run left. The host asks for them after
 *   `run`; asked again, or alone, they run the program themselves, with the input and the arguments
 *   of its last run, and also say what ended it. After a Stop the host asks for them too: they show
 *   the stopped run then, and not later (STOPPED_MS).
 * - `listing` shows the encoded program; it runs nothing.
 *
 * How a program takes turns with the others and ends is in execute.ts.
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { type ProduceContext, serve } from "@paidia/worker";
import { printer } from "../print.ts";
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

/** The documents whose machine is kept after their last run. */
const MAX_KEPT = 4;
/**
 * How long after a Stop, or after the last output that showed it, a stopped run is shown. The host
 * asks for the run's other outputs at once, and nothing tells its request from a later press.
 */
const STOPPED_MS = 1000;

/** Where a run reads its lines, and those that a later run of the program reads again. */
interface Source {
  read(): Promise<string | null>;
  input: string[];
}

const lines = (input: string[]): Source => {
  const left = [...input];
  return { input, read: async () => left.shift() ?? null };
};

/**
 * Text in the page's input field is the whole input; without any, the reader is asked while the
 * program runs (`ctx.input` alone would ask in both cases).
 */
function source(context: ProduceContext, beforeAsking: () => void): Source {
  const { stdin } = context;
  if (stdin) {
    const all = stdin.split(/\r?\n/);
    if (all.at(-1) === "") all.pop();
    return lines(all);
  }
  const input: string[] = [];
  return {
    input,
    read: async () => {
      beforeAsking();
      const line = await context.input();
      if (line !== null) input.push(line);
      return line;
    },
  };
}

/** The text among `items`: a diagnostic belongs to `run`. */
const words = (items: Item[]) => items.filter(({ kind }) => kind === "text/x-ansi");

function start(config: Config) {
  const dialect = DIALECTS[config.dialect];
  const fresh = load();
  /** For the listing, which runs nothing. */
  let assembler: Simulator | undefined;

  /** The last run of a document: its text, its input, and the outputs that have shown it. */
  interface Last {
    text: string;
    argv: string[];
    input: string[];
    status: Status;
    /** The errors of a program that did not assemble, or what ran; absent once others took its place. */
    result?: Problem[] | Ran;
    shown: Set<string>;
    /** When a Stop ended it, or an output showed it after that. */
    stopped?: number;
    /** What is said of its end, where `run` did not say it: the host drops a stopped run's answer. */
    end: Item[];
  }
  /** By the document's URI, the newest last. */
  const last = new Map<string, Last>();
  /** By the document's URI, the run that began last: an older one that ends later is forgotten. */
  const newest = new Map<string, { signal: AbortSignal; ended: Promise<void> }>();

  async function run(
    { uri, text }: { uri: string; text: string },
    firstLine: number,
    argv: string[],
    { read, input }: Source,
    io: Omit<Console, "read">,
  ): Promise<{ status: Status; items: Item[] }> {
    let end = () => {};
    const ended = new Promise<void>((resolve) => {
      end = resolve;
    });
    const me = { signal: io.signal, ended };
    newest.set(uri, me);
    last.delete(uri);
    try {
      const result = await runProgram(fresh(), dialect, text, argv, { ...io, read });
      const told = Array.isArray(result)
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
      if (newest.get(uri) === me) {
        last.set(uri, {
          text,
          argv,
          input,
          status: told.status,
          result,
          shown: new Set(),
          ...(io.signal.aborted
            ? { end: words(told.items), stopped: performance.now() }
            : { end: [] }),
        });
        for (const old of [...last.values()].slice(0, -MAX_KEPT)) delete old.result;
      }
      return told;
    } finally {
      end();
    }
  }

  /** Shows what a run of the program left: the last one, if `output` has not shown it. */
  async function after(
    output: string,
    { document, firstLine, signal }: ProduceContext,
    show: (ran: Ran) => Item[],
  ): Promise<{ status: Status; items: Item[] }> {
    // After a Stop the host may ask at once, while the program is in its last slice.
    const newer = newest.get(document.uri);
    if (newer?.signal.aborted) await newer.ended;
    let kept = last.get(document.uri);
    const gone = kept?.stopped !== undefined && performance.now() - kept.stopped > STOPPED_MS;
    if (kept?.text !== document.text || !kept.result || kept.shown.has(output) || gone) {
      const same = kept?.text === document.text ? kept : undefined;
      const told = await run(document, firstLine, same?.argv ?? [], lines(same?.input ?? []), {
        write: () => {},
        signal,
      });
      kept = last.get(document.uri);
      if (kept) kept.end = words(told.items);
    }
    if (!kept?.result) return { status: "error", items: [] };
    kept.shown.add(output);
    if (kept.stopped !== undefined) kept.stopped = performance.now();
    const { status, result, end } = kept;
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
      run: async (context) => {
        const { print, flush } = printer((items) => context.emit(items));
        // Where the reader is asked, what it printed is the prompt.
        const from = source(context, flush);
        const told = await run(context.document, context.firstLine, context.argv ?? [], from, {
          write: print,
          signal: context.signal,
        });
        if (!context.signal.aborted) flush();
        return told;
      },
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
