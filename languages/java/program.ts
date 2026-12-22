/**
 * Runs a linked program (TeaVM's WebAssembly) once, in an instance of its own: what it prints,
 * its standard input and arguments, and how it ends. A program ends when its `main` has returned
 * and no thread waits: TeaVM's threads take turns on this worker's event loop, so the pending
 * turns are counted here. A thread that reads input the reader has yet to type waits the same
 * way, and `ask` gets the line. Other programs run meanwhile: all a run has is in its call of
 * `runProgram`, and its `signal` stops it alone.
 */
import { load } from "teavm-runtime";

export type Stream = "stdout" | "stderr";

export type Outcome =
  | { ended: "returned" }
  | { ended: "exit"; code: number }
  | { ended: "threw"; error: unknown };

export interface ProgramInput {
  stdin: string;
  argv: string[];
  /**
   * Asks for a line once `stdin` is read, with what the program printed last on its line; `null`
   * is the end of the input. Without it the input ends with `stdin`.
   */
  ask?: ((prompt: string) => Promise<string | null>) | undefined;
  /** Stops the program: `runProgram` rejects, and no thread of it has another turn. */
  signal: AbortSignal;
}

/** Collects the characters a program prints, one call each, into texts. */
export function printer(print: (stream: Stream, text: string) => void, now = performance.now) {
  const units = new Uint16Array(8192);
  let used = 0;
  let current: Stream = "stdout";
  let text = "";
  let printed = Number.NEGATIVE_INFINITY;
  /** What stands on the last line of stdout, without a line feed: where a program asks. */
  let line = "";
  const say = (said: string) => {
    if (current === "stdout") line = (line + said).slice(-1000).split("\n").at(-1) ?? "";
    print(current, said);
  };
  const collect = () => {
    if (used > 0) text += String.fromCharCode(...units.subarray(0, used));
    used = 0;
  };
  const flush = () => {
    collect();
    if (text === "") return;
    const said = text;
    text = "";
    printed = now.call(performance);
    say(said);
  };
  return {
    put(stream: Stream, unit: number) {
      if (stream !== current) {
        flush();
        current = stream;
      }
      units[used++] = unit;
      // At the end of a line, at most every 40 ms, so that a program that never ends still
      // shows what it printed; the first line at once.
      if (unit === 10 && now.call(performance) - printed > 40) flush();
      else if (used === units.length) collect();
    },
    flush,
    /** The prompt: what the program printed since its last line feed. */
    prompt() {
      flush();
      return line;
    },
    /** Shows the line the reader typed where the program asked for it, as a terminal does. */
    echo(typed: string) {
      flush();
      current = "stdout";
      say(`${typed}\n`);
    },
  };
}

export async function runProgram(
  module: BufferSource,
  { stdin, argv, ask, signal }: ProgramInput,
  print: (stream: Stream, text: string) => void,
): Promise<Outcome> {
  const out = printer(print);
  let input = new TextEncoder().encode(stdin);
  let read = 0;
  let ended = ask === undefined;

  let resolve: (outcome: Outcome) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const outcome = new Promise<Outcome>((...settle) => {
    [resolve, reject] = settle;
  });
  // Stopped while the module loads, it has no other handler yet.
  outcome.catch(() => {});
  let over = false;
  const stop = () => {
    over = true;
    for (const timer of turns.values()) clearTimeout(timer);
  };
  const end = (result: Outcome) => {
    if (over) return;
    stop();
    resolve(result);
  };
  const fail = (error: unknown) => {
    stop();
    reject(error);
  };
  /** The threads that wait, each with its timer, or none while it waits for the reader. */
  const turns = new Map<number, ReturnType<typeof setTimeout> | undefined>();
  let offered = 0;
  const turn = (run: () => void) => {
    if (over) return;
    try {
      run();
    } catch (error) {
      end({ ended: "threw", error });
    }
    // What it printed so far, before it waits: a line may be unfinished.
    if (!over) out.flush();
    if (turns.size === 0) end({ ended: "returned" });
  };

  /** The program's next turn waits for the reader's line, not for a time. */
  let awaited = false;
  /** The one request for a line that is open, whichever threads wait for it. */
  let asking: Promise<void> | undefined;
  const nextLine = () => {
    asking ??= (ask?.(out.prompt()) ?? Promise.resolve(null)).then((line) => {
      asking = undefined;
      if (over) return;
      if (line === null) ended = true;
      else {
        out.echo(line);
        input = new TextEncoder().encode(`${line}\n`);
        read = 0;
      }
    });
    return asking;
  };

  signal.throwIfAborted();
  signal.addEventListener("abort", () => fail(signal.reason), { once: true });
  const app = await load(module, {
    stackDeobfuscator: { enabled: true, path: "deobfuscator.wasm", infoLocation: "embedded" },
    onExit: (code) => end({ ended: "exit", code }),
    installImports(imports) {
      Object.assign(imports["teavmConsole"] as Record<string, unknown>, {
        putcharStdout: (unit: number) => out.put("stdout", unit),
        putcharStderr: (unit: number) => out.put("stderr", unit),
        // `System.in` (modules/languages/_java/stdin.patch): the next byte, -1 at the end, -2
        // before the reader's next line, for which the thread then waits.
        getbyteStdin: () => (read < input.length ? input[read++] : ended ? -1 : -2),
        awaitStdin: () => {
          awaited = true;
        },
      });
      imports["teavmAsync"] = {
        offer(instance: unknown, run: (instance: unknown) => void, time: number) {
          const id = ++offered;
          const wake = () => {
            // Not a thread that was interrupted while it waited.
            if (turns.delete(id)) turn(() => run(instance));
          };
          if (awaited) {
            awaited = false;
            turns.set(id, undefined);
            nextLine().then(wake, fail);
          } else turns.set(id, setTimeout(wake, Math.max(0, time - Date.now())));
          return id;
        },
        kill(id: number) {
          clearTimeout(turns.get(id));
          turns.delete(id);
        },
      };
    },
  });
  turn(() => (app.exports as { main(args: string[]): void }).main(argv));
  const result = await outcome;
  out.flush();
  return result;
}
