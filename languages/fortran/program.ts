/**
 * Runs the reader's program, a WebAssembly module that Flang and lld made, on the languages'
 * WASI host (../wasi.ts) with files of its own, and puts what ended it into words.
 */
import { canWait, Files, STACK_FULL, timeOfDay, Wasi } from "../wasi.ts";
import { programModule } from "../program-module.ts";
import { MAIN } from "./source.ts";

/** What a program may keep in files: they are in the worker's memory. */
const ROOM = 64 * 1024 * 1024;

export interface Ended {
  status: number;
  /** Why it ended, if the program did not say so itself. */
  reason?: string;
}

const FULL =
  "The stack is full: a recursion that never ends or goes too deep, or local arrays too large for it";
/** What a trap means, by the browsers' words for it. */
const TRAPS: [RegExp, reason: string][] = [
  [STACK_FULL, FULL],
  [/divi(?:de|sion) by zero/i, "Integer division by zero"],
  [/overflow|unrepresentable/i, "Integer overflow in a division"],
  // An indirect call: the table's bounds, an empty entry, a function of another type.
  [
    /signature|null function|indirect call|call_indirect|table/i,
    "The program called a procedure by a pointer or an argument, and it is not there or takes other arguments",
  ],
  [/out of bounds/i, "The program used an address outside its memory"],
  [/unreachable/i, "The program came to an instruction that ends it, without a message"],
];

export function explain(error: unknown): Ended {
  const text = error instanceof Error ? error.message : String(error);
  const reason = TRAPS.find(([words]) => words.test(text))?.[1];
  return { status: 134, reason: reason ?? text };
}

export async function runProgram(
  program: Uint8Array,
  options: {
    args: string[];
    stdin: string;
    /** Asks the reader for a line of input, where there is no `stdin`. */
    ask: () => Promise<string | null>;
    write: (stream: 1 | 2, bytes: Uint8Array) => void;
    beforeSleep: () => void;
  },
): Promise<Ended> {
  const clock = timeOfDay();
  const files = new Files(ROOM, clock);
  // Where a scratch file goes, and `/dev/null`, a file like another here.
  for (const name of ["tmp", "dev"]) files.root.entries.set(name, files.directory());
  const { ask, ...given } = options;
  const wasi = new Wasi({
    ...given,
    args: [MAIN.replace(/\..*/, ""), ...options.args],
    files,
    timeOfDay: clock,
    stdin: { rest: new TextEncoder().encode(options.stdin) },
    ...(options.stdin === "" ? { ask } : {}),
  });
  const instance = await WebAssembly.instantiate(programModule(program), {
    wasi_snapshot_preview1: wasi.imports as WebAssembly.ModuleImports,
  });
  // Also with an input text: in Chromium a program that can wait has a larger stack.
  const ended = canWait ? await wasi.runWaiting(instance) : wasi.run(instance);
  // A parent process sees 8 bits of it.
  if ("status" in ended) return { status: ended.status & 0xff };
  // The stack lies below everything else: one that is full leaves the memory.
  const stack = instance.exports["__stack_pointer"] as WebAssembly.Global;
  return stack.value < 64 * 1024 ? { status: 134, reason: FULL } : explain(ended.error);
}
