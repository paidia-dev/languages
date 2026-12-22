/**
 * A run on a virtual machine of Erlang's, for each language there is on it: what the program
 * and its processes print streams as `text/x-ansi`, and what stops it ends the output, with a
 * diagnostic at its place.
 */
import type { Item } from "@paidia/protocol";
import type { Diagnostic, ProduceContext, Produced } from "@paidia/worker";
import { printer, type Stream } from "../print.ts";
import { type Answer, type Finding, Halted, type Machine, type Request } from "./machine.ts";
import { program, range, setupFiles } from "./places.ts";

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

/** A pause in the output after which the lines that wait go out (milliseconds; more than the printer's). */
const LATER = 50;

const failure = (text: string): Item => ({
  kind: "text/x-ansi",
  data: { stream: "stderr", text: text.replace(/\n?$/, "\n") },
});

/**
 * Where in the document each finding is, as LSP has it. The reader's code starts at line `first`;
 * a warning about what the page put before it is not the reader's to act on, so it is left out.
 */
export function placed(
  found: Finding[],
  document: string,
  source: string,
  first = 0,
): Diagnostic[] {
  // A finding without a line is shown at the first of the reader's.
  const lineOf = (d: Finding) =>
    d.line === 0 ? first && first + 1 : d.line + (d.hidden ? 0 : first);
  const shown = found.filter((d) => !d.hidden || d.severity === 1);
  return shown.map((d) => ({
    range: range(document, lineOf(d), d.column),
    severity: d.severity,
    source,
    message: d.message,
  }));
}

/**
 * Text as it comes, as whole lines. While a program runs, other work goes on here too, so the last
 * lines of a burst need not wait for the next one or for the program's end.
 */
export function printing(emit: (items: Item[]) => void) {
  const { print, flush } = printer(emit);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };
  const write = (stream: Stream, bytes: Uint8Array) => {
    const text = decoders[stream].decode(bytes, { stream: true });
    if (text === "") return;
    print(stream, text);
    clearTimeout(timer);
    // Nothing more to print, but by now the lines that wait may go.
    timer = setTimeout(() => print(stream, ""), LATER);
  };
  const end = () => {
    clearTimeout(timer);
    flush();
  };
  return { write, end };
}

/** What failed, for the output's pane, and what was found at its places in the text. */
export function ended(answer: Answer, document: string, source: string, first: number): Produced {
  const ok = answer.status === "ok";
  const items: Item[] = answer.text && !ok ? [failure(answer.text)] : [];
  const found = placed(answer.diagnostics ?? [], document, source, first);
  if (found.length > 0) items.push({ kind: DIAGNOSTICS, data: found });
  return { status: ok ? "ok" : "error", items };
}

/** So many at once: each takes memory of its own. */
const MOST = 4;

/** Rejects once the signal aborts. */
const aborted = (signal: AbortSignal) =>
  new Promise<never>((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });

/**
 * The virtual machines of a worker, which every playground on a page shares. Each request has one
 * to itself until its answer. A run's ends with the run or at its Stop, whatever the program does,
 * so no program finds what another left. The next one starts then, while the reader looks at the
 * output: only a Run pressed at once waits for it.
 */
export function machines(start: () => Promise<Machine>, first: Machine) {
  /** Those no request has. They may still be starting. */
  const idle: Promise<Machine>[] = [Promise.resolve(first)];
  const waiting: ((machine: Promise<Machine>) => void)[] = [];
  let all = 1;
  /** Those that answer soon: the next request waits for one of them. */
  let soon = 0;

  const begin = () => {
    all++;
    return start();
  };
  const serve = () => {
    while (waiting.length > 0) {
      const machine = idle.pop() ?? (soon === 0 && all < MOST ? begin() : undefined);
      if (machine === undefined) return;
      waiting.shift()?.(machine);
    }
    while (idle.length > 1) {
      all--;
      void idle.pop()?.then(
        (m) => m.end(),
        () => {},
      );
    }
  };
  /** One for the next request, which need not wait for it to start. */
  const spare = () => {
    if (idle.length > 0 || soon > 0 || all === MOST) return;
    const next = begin();
    idle.push(next);
    // The request that would have had it tries again, and hears why.
    next.catch(() => {
      const at = idle.indexOf(next);
      if (at < 0) return;
      idle.splice(at, 1);
      all--;
    });
  };
  /** A machine, or the signal's reason if it aborts first. */
  const take = (signal: AbortSignal) =>
    new Promise<Machine>((resolve, reject) => {
      const given = (machine: Promise<Machine>) => {
        signal.removeEventListener("abort", left);
        machine.then(resolve, (error: unknown) => {
          all--;
          reject(error);
          serve();
        });
      };
      const left = () => {
        waiting.splice(waiting.indexOf(given), 1);
        reject(signal.reason);
      };
      signal.addEventListener("abort", left, { once: true });
      waiting.push(given);
      serve();
    });

  /** One request, on a machine of its own. A signal that aborts ends it. */
  return async (
    request: Request,
    signal: AbortSignal,
    write?: (stream: Stream, bytes: Uint8Array) => void,
  ): Promise<Answer> => {
    signal.throwIfAborted();
    const machine = await take(signal);
    const brief = request.do !== "run" && !machine.light;
    if (brief) soon++;
    let keep = false;
    try {
      const asked = machine.ask(request, write);
      const answer = await (brief ? asked : Promise.race([asked, aborted(signal)]));
      keep = request.do !== "run" && answer.error === undefined;
      return answer;
    } finally {
      if (brief) soon--;
      if (keep) idle.push(Promise.resolve(machine));
      else {
        machine.end();
        all--;
      }
      serve();
      if (!keep) spare();
    }
  };
}

export interface Runner {
  /** One request. That `playground.erl` itself failed is an error. */
  ask(request: Request, signal: AbortSignal): Promise<Answer>;
  /** The program, compiled and run. */
  run(context: ProduceContext): Promise<Produced>;
}

/** Programs of `source` (`erlang`), each the file `file`, on a virtual machine that has started. */
export async function runner(
  startMachine: () => Promise<Machine>,
  source: string,
  file: string,
): Promise<Runner> {
  const request = machines(startMachine, await startMachine());

  const ask = async (...asked: Parameters<typeof request>) => {
    const answer = await request(...asked);
    if (answer.error !== undefined) throw new Error(answer.error);
    return answer;
  };

  const run = async (asked: ProduceContext) => {
    const { document, firstLine, context, stdin, argv, emit, signal } = asked;
    // Between a Stop and the program's end there is more to print, and `emit` throws.
    const print = printing((items) => {
      if (!signal.aborted) emit(items);
    });
    let answer: Answer;
    try {
      answer = await ask(
        {
          do: "run",
          ...program(document.text, firstLine),
          file,
          stdin: stdin ?? "",
          argv: argv ?? [],
          setup: setupFiles(context),
        },
        signal,
        print.write,
      );
    } catch (error) {
      if (!(error instanceof Halted)) throw error;
      answer = error.normal ? { status: "ok" } : { status: "error", text: error.message };
    } finally {
      print.end();
    }
    return ended(answer, document.text, source, firstLine);
  };

  return { ask, run };
}
