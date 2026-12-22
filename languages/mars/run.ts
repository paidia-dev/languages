/**
 * The run worker of the RISC-V and the MIPS package: assembles the program with the simulator's
 * own assembler and runs it there. Several documents may share this worker and run at once: each
 * run has a simulator of its own, since one holds a single program (simulator.ts).
 *
 * - `run` streams what the program prints and gives it the reader's input; where a fault stopped
 *   it is a diagnostic.
 * - `registers` and `memory` show what the document's last run left, also one that Stop ended. The
 *   host asks for them after `run`; asked again, or alone, they run the program themselves, with
 *   the input of its last run.
 * - `listing` shows the encoded program; it runs nothing.
 *
 * How a program takes turns with the others and ends is in execute.ts.
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { type ProduceContext, serve } from "@paidia/worker";
import { printer } from "../print.ts";
import { assemble, type Problem } from "./assemble.ts";
import type { Dialect } from "./dialect.ts";
import { DIALECTS } from "./dialects.ts";
import type { Console } from "./execute.ts";
import { memory } from "./memory.ts";
import { errors, type Ran, report, run as runProgram, type Status } from "./program.ts";
import { listing, registers } from "./show.ts";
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
 * What reads the program's next line. Text in the page's input field is the whole input; without
 * any, the reader is asked while the program runs (`ctx.input` alone would ask in both cases).
 */
function reader({ stdin, input }: ProduceContext): () => Promise<string | null> {
  if (!stdin) return () => input();
  const lines = stdin.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  return async () => lines.shift() ?? null;
}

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
  }
  /** By the document's URI, the newest last. */
  const last = new Map<string, Last>();
  /** By the document's URI, the run that began last: an older one that ends later is forgotten. */
  const newest = new Map<string, { signal: AbortSignal; ended: Promise<void> }>();

  async function run(
    { uri, text }: { uri: string; text: string },
    firstLine: number,
    argv: string[],
    io: Console,
  ): Promise<{ status: Status; items: Item[] }> {
    let end = () => {};
    const ended = new Promise<void>((resolve) => {
      end = resolve;
    });
    const me = { signal: io.signal, ended };
    newest.set(uri, me);
    last.delete(uri);
    try {
      const input: string[] = [];
      const result = await runProgram(fresh(), dialect, text, argv, {
        write: io.write,
        signal: io.signal,
        read: async () => {
          const line = await io.read();
          if (line !== null) input.push(line);
          return line;
        },
      });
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
        last.set(uri, { text, argv, input, status: told.status, result, shown: new Set() });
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
    if (kept?.text !== document.text || !kept.result || kept.shown.has(output)) {
      const same = kept?.text === document.text ? kept : undefined;
      const again = [...(same?.input ?? [])];
      await run(document, firstLine, same?.argv ?? [], {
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
    name: dialect.tool,
    outputs: config.outputs,
    produce: {
      run: async (context) => {
        const { print, flush } = printer((items) => context.emit(items));
        const read = reader(context);
        const told = await run(context.document, context.firstLine, context.argv ?? [], {
          read: () => {
            // Where the reader is asked, what it printed is the prompt.
            if (!context.stdin) flush();
            return read();
          },
          write: print,
          signal: context.signal,
        });
        if (!context.signal.aborted) flush();
        return told;
      },
      registers: (context) =>
        after("registers", context, ({ program, before }) =>
          registers(program, dialect, before, context.document.text),
        ),
      memory: (context) =>
        after("memory", context, ({ program, written }) => memory(program, written)),
      listing: ({ document, firstLine }) => {
        assembler ??= fresh();
        const { problems, program } = assemble(assembler, dialect, document.text);
        return program
          ? { status: "ok", items: listing(program, dialect, document.text) }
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
