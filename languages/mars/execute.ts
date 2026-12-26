/**
 * Runs an assembled program to its end in slices, so that the worker hears the host between two
 * of them: Stop, or another document's run. A program that does not end is stopped after
 * `MAX_MS`, before the host's own limit, which would lose the simulator and with it the registers.
 *
 * What a system call asks of the page is answered here. After a Stop nothing is thrown from a
 * timer or a callback, which would end the worker that other documents share: a wait ends early,
 * and the run is given up after the slice.
 */
import { type Handlers, type Program, type RuntimeError, STOP } from "./simulator.ts";

/** How long a program runs, without its waits for input. */
export const MAX_MS = 20_000;
/** How long it computes before the worker hears the host. */
const SLICE_MS = 40;

type Stream = "stdout" | "stderr";

export type Outcome =
  | { by: "exit"; code: number }
  /** It ran past its last instruction, or has none. */
  | { by: "end" }
  | { by: "nothing" }
  | { by: "breakpoint" }
  | { by: "time" }
  | { by: "stopped" }
  /** `line` is 1-based, or null where the simulator knows none. */
  | { by: "fault"; line: number | null; message: string; typed?: string };

/** Where a program's input comes from and what it prints goes to. */
export interface Console {
  /** The next line, without its line feed; null at the end. */
  read(): Promise<string | null>;
  write(stream: Stream, text: string): void;
  signal: AbortSignal;
}

/** What the program reads: the reader's lines, as bytes. */
class Input {
  private rest = new Uint8Array();
  /** Whether `rest` is what a call for single characters left of a line. */
  private partly = false;
  /** The last line a call took whole, for the message of one that wanted a number. */
  line: string | undefined;
  private readonly ask: () => Promise<string | null>;

  constructor(ask: () => Promise<string | null>) {
    this.ask = ask;
  }

  /** Whether there is more, after it has asked the reader for it. */
  private async more(): Promise<boolean> {
    if (this.rest.length > 0) return true;
    const line = await this.ask();
    if (line === null) return false;
    this.rest = new TextEncoder().encode(`${line}\n`);
    this.partly = false;
    return true;
  }

  /** The next line. The end of a line whose characters were read one by one is not one more line. */
  async whole(): Promise<string> {
    if (this.partly && this.rest.length === 1) this.rest = new Uint8Array();
    if (!(await this.more())) throw new Error(ENDED);
    this.line = new TextDecoder().decode(this.rest).replace(/\n$/, "");
    this.rest = new Uint8Array();
    return this.line;
  }

  async character(): Promise<string> {
    if (!(await this.more())) throw new Error(ENDED);
    const [first = ""] = new TextDecoder().decode(this.rest);
    this.rest = this.rest.subarray(new TextEncoder().encode(first).length);
    this.partly = true;
    return first;
  }

  /** At most `length` bytes of one line, none at the end. */
  async bytes(length: number): Promise<[number, number[]]> {
    if (length <= 0 || !(await this.more())) return [0, []];
    const taken = [...this.rest.subarray(0, length)];
    this.rest = this.rest.subarray(length);
    this.partly = true;
    return [taken.length, taken];
  }
}

export const ENDED = "The input has ended, and the program reads on";
const FILES =
  "There are no files here: a program reads from 0, the input, and writes to 1 and 2, the output";
const DIALOGS = "There are no dialogs here: the calls 1 to 12 print, and read a line of the input";

/** What a call asks for that is not here. */
const REFUSED: Record<string, string> = {
  ...Object.fromEntries(
    [
      "openFile",
      "closeFile",
      "readFile",
      "writeFile",
      "seekFile",
      "unlink",
      "mkdir",
      "rmdir",
      "rename",
      "stat",
      "getdents",
    ].map((name) => [name, FILES]),
  ),
  confirm: DIALOGS,
  inputDialog: DIALOGS,
  outputDialog: DIALOGS,
  midiOut: "There is no sound here",
  waitForInterrupt: "No interrupt comes here, so this would wait for ever",
};

/**
 * Lets the worker take its messages, and the other runs their slice. A message to itself would come
 * sooner than a timer, but in WebKit before every timer too, and the simulator waits for some.
 */
const turn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Runs `program`, which is assembled and at its start. With `step` it runs an instruction at a time,
 * and is given up, as `stopped`, where that says false.
 */
export async function execute(
  program: Program,
  io: Console,
  step?: () => boolean,
): Promise<Outcome> {
  const { signal } = io;
  // A Stop ends a wait, and the program may go on to print before its slice is over.
  const write: Console["write"] = (stream, printed) => {
    if (!signal.aborted) io.write(stream, printed);
  };
  /** The time that waits for the reader have taken. */
  let waited = 0;
  const input = new Input(async () => {
    const start = performance.now();
    try {
      return await io.read();
    } catch (error) {
      // A Stop ends the wait; the run is given up below.
      if (signal.aborted) return null;
      throw error;
    } finally {
      waited += performance.now() - start;
    }
  });
  const text: Record<Stream, TextDecoder> = {
    stdout: new TextDecoder(),
    stderr: new TextDecoder(),
  };
  // Bytes a program writes can end amid a character, which its next ones complete.
  const bytes = (stream: Stream) => (written: ArrayLike<number>) =>
    write(stream, text[stream].decode(Uint8Array.from(written), { stream: true }));
  const flush = () => {
    for (const stream of ["stdout", "stderr"] as const) {
      const rest = text[stream].decode();
      if (rest) write(stream, rest);
    }
  };
  const line = () => input.whole();
  const handlers: Handlers = {
    readInt: line,
    readFloat: line,
    readDouble: line,
    readString: line,
    readChar: () => input.character(),
    stdIn: (length) => input.bytes(length),
    printString: (printed) => {
      flush();
      write("stdout", printed);
    },
    stdOut: bytes("stdout"),
    stdErr: bytes("stderr"),
    sleep: (ms) =>
      new Promise((resolve) => {
        const end = () => {
          clearTimeout(timer);
          signal.removeEventListener("abort", end);
          resolve();
        };
        const timer = setTimeout(end, Math.max(0, ms));
        signal.addEventListener("abort", end);
        if (signal.aborted) end();
      }),
    time: () => Date.now(),
    elapsedTime: () => performance.now(),
    ...Object.fromEntries(
      Object.entries(REFUSED).map(([name, message]) => [
        name,
        () => {
          throw new Error(message);
        },
      ]),
    ),
  };
  for (const [name, handler] of Object.entries(handlers)) program.registerHandler(name, handler);

  let left = MAX_MS;
  let slice = 20_000;
  let turned = performance.now();
  for (;;) {
    if (step && !step()) return { by: "stopped" };
    const start = performance.now();
    waited = 0;
    let reason: number;
    try {
      reason = await program.simulateWithLimit(step ? 1 : slice);
    } catch (error) {
      flush();
      if (signal.aborted) return { by: "stopped" };
      const { kind, line, message } = error as RuntimeError;
      const typed = input.line;
      return {
        by: "fault",
        line: line ?? null,
        // One without a kind is the engine's: no memory left, say.
        message: kind === undefined || kind === "internal" ? "Internal error" : message,
        ...(typed === undefined ? {} : { typed }),
      };
    }
    const spent = performance.now() - start - waited;
    if (signal.aborted) return { by: "stopped" };
    if (reason !== STOP.limit) flush();
    if (reason === STOP.exit) return { by: "exit", code: program.exitCode };
    if (reason === STOP.end) return { by: "end" };
    if (reason === STOP.breakpoint) return { by: "breakpoint" };
    left -= spent;
    if (left <= 0) {
      flush();
      return { by: "time" };
    }
    // At most four times as long as the last one: it may have been a pause of the engine.
    slice = Math.max(1000, Math.round(slice * Math.min(4, SLICE_MS / Math.max(1, spent))));
    // A timer may take 4 ms.
    if (step && performance.now() - turned < SLICE_MS) continue;
    await turn();
    turned = performance.now();
  }
}
