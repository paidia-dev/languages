/**
 * Runs the reader's program, a WebAssembly module that clang and lld made, on the WASI host
 * (../wasi.ts) with files of its own, and puts what ended it into words.
 */
import { programModule } from "../program-module.ts";
import { canWait, Files, STACK_FULL, timeOfDay, Wasi } from "../wasi.ts";

/** What a program may keep in files: they are in the worker's memory. */
const ROOM = 64 * 1024 * 1024;

export interface Ended {
  status: number;
  /** What a shell would say of a program that a signal ended. */
  reason?: string;
}

const FULL =
  "Segmentation fault: the stack is full: a recursion that never ends or is too deep for this browser, or local variables too large for it";
/** What a trap means, by the browsers' words for it. */
const TRAPS: [RegExp, status: number, reason: string][] = [
  [/unreachable/i, 134, "Aborted"],
  [STACK_FULL, 139, FULL],
  // An indirect call: the table's bounds, an empty entry, a function of another type.
  [
    /signature|null function|indirect call|call_indirect|table/i,
    139,
    "Segmentation fault: a call through a pointer that is no function of its type, or of a pure virtual function",
  ],
  [/out of bounds/i, 139, "Segmentation fault: an address outside the program's memory"],
];

export function explain(error: unknown): { status: number; reason: string } {
  const text = error instanceof Error ? error.message : String(error);
  for (const [words, status, reason] of TRAPS) if (words.test(text)) return { status, reason };
  return { status: 134, reason: `Aborted: ${text}` };
}

export async function runProgram(
  program: Uint8Array,
  options: {
    args: string[];
    stdin: string;
    /** Asks the reader for a line of input, where there is no `stdin`. */
    ask: () => Promise<string | null>;
    /** The files that are there when it starts, in its working directory. */
    files?: readonly { name: string; text: string }[];
    write: (stream: 1 | 2, bytes: Uint8Array) => void;
    beforeSleep: () => void;
    /** Gets what the program exports, once it has ended by itself. */
    left?: (exports: WebAssembly.Exports, status: number) => void;
    /** The program is one for wasm64 (../wasi.ts). */
    wide?: boolean;
    /** The program ends because its behaviour is undefined: how, and where; `file` may be "". */
    onUndefined: (message: string, file: string, line: number, column: number) => void;
  },
): Promise<Ended> {
  // The C library keeps a line without its end: shown before the program asks, writes to stderr or
  // ends, the order is the program's own (runtime/ubsan.c has `flush`).
  const flush = () => wasi.run(instance, "flush");
  const clock = timeOfDay();
  const { ask, ...given } = options;
  const files = new Files(ROOM, clock);
  for (const { name, text } of options.files ?? []) files.write(name, text);
  const wasi = new Wasi({
    ...given,
    write: (stream, bytes) => {
      if (stream === 2) flush();
      options.write(stream, bytes);
    },
    files,
    timeOfDay: clock,
    stdin: { rest: new TextEncoder().encode(options.stdin) },
    ...(options.stdin === ""
      ? {
          ask: () => {
            flush();
            return ask();
          },
        }
      : {}),
  });
  const instance = await WebAssembly.instantiate(programModule(program), {
    wasi_snapshot_preview1: wasi.imports as WebAssembly.ModuleImports,
    playground: {
      // Called by runtime/ubsan.c.
      undefined: (file: number, line: number, column: number, message: number) => {
        const text = (at: number) => {
          const memory = instance.exports["memory"] as WebAssembly.Memory;
          // In a program for wasm64 an address is a `bigint`.
          const bytes = new Uint8Array(memory.buffer, Number(at));
          return new TextDecoder().decode(bytes.subarray(0, bytes.indexOf(0)));
        };
        flush();
        options.onUndefined(text(message), text(file), line, column);
      },
    },
  });
  const stack = instance.exports["__stack_pointer"] as WebAssembly.Global;
  const top = stack.value;
  // A C++ program starts in runtime/start.cpp.
  const entry = "start" in instance.exports ? "start" : "_start";
  // Also with an input text: in Chromium a program that can wait has a larger stack.
  const ended = canWait ? await wasi.runWaiting(instance, entry) : wasi.run(instance, entry);
  // A parent process sees 8 bits of it.
  if ("status" in ended) {
    const status = ended.status & 0xff;
    options.left?.(instance.exports, status);
    return { status };
  }
  // The stack lies below everything else: one that is full leaves the memory.
  const full = stack.value < 64 * 1024;
  stack.value = top;
  flush();
  return full ? { status: 139, reason: FULL } : explain(ended.error);
}
