/**
 * A run on a virtual machine of Erlang's, for each language there is on it: what the program
 * and its processes print streams as `text/x-ansi`, and what stops it ends the output, with a
 * diagnostic at its place.
 */
import type { Item } from "@paidia/protocol";
import type { Diagnostic, ProduceContext, Produced } from "@paidia/worker";
import {
  type Answer,
  type Finding,
  Halted,
  type Machine,
  type Request,
  type Stream,
} from "./machine.ts";
import { program, range, setupFiles } from "./places.ts";

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

/** Output goes to the page at most this often (milliseconds), but the first at once. */
const EVERY = 40;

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

/** Text as it comes, in pieces of one stream each, sent on at most every `EVERY` milliseconds. */
function printer(emit: (items: Item[]) => void) {
  let pending: { stream: Stream; text: string } | undefined;
  let sent = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (pending === undefined) return;
    const item: Item = { kind: "text/x-ansi", data: pending };
    pending = undefined;
    sent = performance.now();
    emit([item]);
  };
  const write = (stream: Stream, bytes: Uint8Array) => {
    const text = decoders[stream].decode(bytes, { stream: true });
    if (text === "") return;
    if (pending !== undefined && pending.stream !== stream) flush();
    pending = { stream, text: (pending?.text ?? "") + text };
    if (performance.now() - sent > EVERY) flush();
    else timer ??= setTimeout(flush, EVERY);
  };
  return { write, flush };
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

/**
 * The virtual machines of a worker, which every playground on a page shares. Each request has
 * one to itself until its answer, so that a program that waits keeps its processes, its output
 * and its end, whatever runs beside it. One is kept for the next request, unless its program left
 * something behind.
 */
export function machines(start: () => Promise<Machine>, first: Machine) {
  const idle: Promise<Machine>[] = [Promise.resolve(first)];
  const waiting: ((machine: Promise<Machine>) => void)[] = [];
  let all = 1;
  /**
   * Those free soon, whose request is no run or whose program was stopped: the next request
   * waits for one of them.
   */
  let soon = 0;

  const begin = () => {
    all++;
    const machine = start();
    // Who takes it hears of a failure.
    machine.catch(() => {});
    return machine;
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
  /** One is gone. The next request need not wait for another to start. */
  const gone = () => {
    all--;
    if (idle.length === 0) idle.push(begin());
  };
  /** A machine, or the signal's reason if it aborts first. */
  const take = (signal: AbortSignal) =>
    new Promise<Machine>((resolve, reject) => {
      const given = (machine: Promise<Machine>) => {
        signal.removeEventListener("abort", aborted);
        machine.then(resolve, (error: unknown) => {
          all--;
          reject(error);
          serve();
        });
      };
      const aborted = () => {
        waiting.splice(waiting.indexOf(given), 1);
        reject(signal.reason);
      };
      signal.addEventListener("abort", aborted, { once: true });
      waiting.push(given);
      serve();
    });

  /** One request, on a machine of its own. A signal that aborts ends its program. */
  return async (
    request: Request,
    signal: AbortSignal,
    write?: (stream: Stream, bytes: Uint8Array) => void,
  ): Promise<Answer> => {
    signal.throwIfAborted();
    const machine = await take(signal);
    let asked = false;
    let short = request.do !== "run";
    if (short) soon++;
    const stop = () => {
      if (short) return;
      short = true;
      soon++;
      machine.stop();
    };
    signal.addEventListener("abort", stop, { once: true });
    try {
      signal.throwIfAborted();
      asked = true;
      const answer = await machine.ask(request, write);
      if (answer.spent || answer.error !== undefined) {
        machine.end();
        gone();
      } else idle.push(Promise.resolve(machine));
      return answer;
    } catch (error) {
      if (!asked) idle.push(Promise.resolve(machine));
      else if (error instanceof Halted) gone();
      else all--;
      throw error;
    } finally {
      signal.removeEventListener("abort", stop);
      if (short) soon--;
      serve();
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
    const print = printer((items) => {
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
      // The program ended the virtual machine itself.
      answer =
        error.code === 0
          ? { status: "ok" }
          : { status: "error", text: `The program ended with status ${error.code}.` };
    } finally {
      print.flush();
    }
    return ended(answer, document.text, source, firstLine);
  };

  return { ask, run };
}
