/**
 * Runs the reader's program, a WebAssembly module that Zig made, on the WASI host of the C package
 * (../cc/wasi.ts) with files of its own, and puts what ended it into words.
 */
import { canWait, Files, STACK_FULL, timeOfDay, Wasi } from "../cc/wasi.ts";
import type { Beside } from "./source.ts";

/** What a program may keep in files: they are in the worker's memory. */
const ROOM = 64 * 1024 * 1024;
/** How many calls V8 tells of a stack; the others tell all. */
const CALLS = 64;

export interface Ended {
  status: number;
  /** What ended it, if it did not end by itself. */
  error?: unknown;
}

/** What a trap means, by the browsers' words for it. */
const TRAPS: [RegExp, reason: string][] = [
  [
    STACK_FULL,
    "The stack is full: a recursion that never ends or goes too deep, or local variables too large for it",
  ],
  [/divi(?:de|sion) by zero/i, "Integer division by zero"],
  [/overflow|unrepresentable/i, "A number does not fit into the integer type it is turned into"],
  [
    /signature|null function|indirect call|call_indirect|table/i,
    "The program called a function by a pointer, and it is not there or has another type",
  ],
  // The stack is the first in memory: one that is full leaves it.
  [/out of bounds/i, "The stack is full, or the program used an address outside its memory"],
  [/unreachable/i, "The program came to an instruction that ends it, without a message"],
];

/** Why a program ended, by the trap or the browser's error. */
export function explain(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return TRAPS.find(([words]) => words.test(text))?.[1] ?? text;
}

/** Waits so many milliseconds; a run that is stopped meanwhile ends it. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    // A longer time would be none.
    const timer = setTimeout(
      () => {
        signal.removeEventListener("abort", stop);
        resolve();
      },
      Math.min(ms, 2 ** 31 - 1),
    );
    signal.addEventListener("abort", stop, { once: true });
  });
}

export async function runProgram(
  module: WebAssembly.Module,
  options: {
    args: string[];
    stdin: string;
    files: readonly Beside[];
    /** Asks the reader for a line of input, where there is no `stdin`. */
    ask?: () => Promise<string | null>;
    write: (stream: 1 | 2, bytes: Uint8Array) => void;
    beforeSleep: () => void;
    /** Ends the wait of a program that sleeps. */
    signal: AbortSignal;
    /** Whether the program sees no terminal: it then prints without colours. */
    piped?: boolean;
  },
): Promise<Ended> {
  const { ask, stdin, files: beside, args, signal, ...given } = options;
  const clock = timeOfDay();
  const files = new Files(ROOM, clock);
  for (const { name, text } of beside) files.write(name, text);
  const wasi = new Wasi({
    ...given,
    args: ["main", ...args],
    files,
    preopens: [[".", "/"]],
    throwsAtExit: true,
    timeOfDay: clock,
    stdin: { rest: new TextEncoder().encode(stdin) },
    ...(ask && stdin === "" ? { ask } : {}),
    sleep: (ms) => pause(ms, signal),
  });
  const instance = await WebAssembly.instantiate(module, {
    wasi_snapshot_preview1: wasi.imports as WebAssembly.ModuleImports,
  });
  (Error as { stackTraceLimit?: number }).stackTraceLimit = CALLS;
  const ended = canWait ? await wasi.runWaiting(instance) : wasi.run(instance);
  // A parent process sees 8 bits of it.
  return "status" in ended ? { status: ended.status & 0xff } : { status: 134, error: ended.error };
}
