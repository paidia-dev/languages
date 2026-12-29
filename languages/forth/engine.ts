/**
 * Gforth (`gforth.wasm`, playground.c; its image `gforth.fi`) behind one call:
 * run a program on a fresh instance. The module holds the engine, the image
 * all of Gforth's words, and a file system in memory the program's text and
 * its files; what it reads (`KEY`, `ACCEPT`) is the reader's input. Gforth
 * says itself what went wrong and where, in the report read here (`failureOf`).
 */
import { endedWith } from "../ended.ts";

export interface Gforth {
  module: WebAssembly.Module;
  image: Uint8Array;
  /** The files that `require` finds, by name; only for a program that asks for one (`includes`). */
  library?: Record<string, string>;
}

/** Where a program is, and what it holds there: told before each word that is read or run (page.fs). */
export interface Moment {
  /**
   * Whether Gforth is about to read a word and run it, to read one of a definition and compile it, or to run one of
   * a definition.
   */
  kind: "read" | "compile" | "run";
  /** The line, from 0, and where in it the word before ends. */
  line: number;
  from: number;
  /** The stacks, the top last. */
  stack: number[];
  floats: number[];
  /** Where the data of the newest word begins, and where all of the program's data ends. */
  body: number;
  here: number;
  memory: DataView;
}

/** Whether a program may read a file of source text: it names one of the words that do. */
export const includes = (source: string): boolean => /include|require|needs/i.test(source);

interface Exports {
  memory: WebAssembly.Memory;
  _initialize(): void;
  malloc(bytes: number): number;
  put_file(name: number, bytes: number, length: number): void;
  /** Runs the program, and gives what the run ended with (page.fs). With 1 it tells each step. */
  run(steps: 0 | 1): number;
  /** Goes on after a trap, with the number Gforth throws for it. */
  resume(thrown: number): number;
  stack_top(): number;
  stack_base(): number;
  float_top(): number;
  float_base(): number;
  emscripten_stack_get_current(): number;
  _emscripten_stack_restore(at: number): void;
}

/** What a run ends with (page.fs): `LEFT`, or one of the others above 24 bits for the line. */
const LEFT = 0;
const FAILED = 1;
const AT_THE_END = 2;
const EARLY = 3;
const IN_A_DEFINITION = 4;
/** What `resume` gives when one fault follows the other and nothing goes on (playground.c). */
const DAMAGED = 5;
/** What tells a moment on stderr (page.fs): a kind by its number, and six cells more. */
const KINDS = ["read", "compile", "run"] as const;
const MOMENT_SIZE = 28;
/** The numbers of the standard for what WebAssembly stops. */
const INVALID_ADDRESS = -9;
const OUT_OF_RANGE = -11;
/** Gforth reads text as UTF-8 where the locale says so. */
const LOCALE = "LANG=C.UTF-8\0";
/** `errno` for a function this system does not have. */
const NOT_SUPPORTED = 52;

export interface Failure {
  message: string;
  /** The program's line, from 0, and the word there; none where Gforth cannot tell any more. */
  at?: Place;
  /** The calls that led there, the innermost first: a line, from 0, and the word it called. */
  calls: { line: number; word: string }[];
}

interface Place {
  line: number;
  from: number;
  to: number;
}

export interface Outcome {
  failure?: Failure;
  /** Whether the program ended itself, with `BYE` or `QUIT`. */
  left: boolean;
  /** The stacks a program that ended leaves, the top last. */
  stack: number[];
  floats: number[];
}

/** How the program's end inside Gforth reaches the call that started it. */
class Exit extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`exit ${status}`);
    this.status = status;
  }
}

export function interpret(
  { module, image, library = {} }: Gforth,
  source: string,
  stdin: string,
  write: (stream: 1 | 2, text: string) => void,
  /** Hears of a read that finds the input at its end. */
  atEnd?: () => void,
  /** Hears of each moment, if the program is watched, and says whether it goes on. */
  watch?: (moment: Moment) => boolean,
): Outcome {
  const encoder = new TextEncoder();
  const input = encoder.encode(stdin);
  let read = 0;
  let pastEnd = false;
  /** Gforth's report of an error, from the byte 0 on (page.fs). */
  let report: string | undefined;
  const decoders = { 1: new TextDecoder(), 2: new TextDecoder() };

  let forth: Exports | undefined;
  const memory = () => (forth as Exports).memory.buffer;
  const view = () => new DataView(memory());
  /** The cells and the floats of a stack whose top is at the address, the top last. */
  const cells = (top: number): number[] => {
    const own: number[] = [];
    for (let at = (forth as Exports).stack_base() - 4; at >= top; at -= 4)
      own.push(view().getInt32(at, true));
    return own;
  };
  const reals = (top: number): number[] => {
    const own: number[] = [];
    for (let at = (forth as Exports).float_base() - 8; at >= top; at -= 8)
      own.push(view().getFloat64(at, true));
    return own;
  };
  const lines = source.split("\n");
  const momentAt = (at: number): Moment | undefined => {
    const [told = 0, offset = 0, row = 0, stack = 0, floats = 0, here = 0, body = 0] =
      new Int32Array(memory(), at, MOMENT_SIZE / 4);
    const kind = KINDS[told - 1];
    const line = row - 1;
    return (
      kind && {
        kind,
        line,
        from: characterAt(lines[line] ?? "", offset),
        stack: cells(stack),
        floats: reals(floats),
        body,
        here,
        memory: view(),
      }
    );
  };

  const page = {
    print: (stream: 1 | 2, at: number, length: number) => {
      if (watch && stream === 2 && length === MOMENT_SIZE && at % 4 === 0) {
        const moment = momentAt(at);
        if (moment) {
          if (!watch(moment)) throw new Exit(LEFT);
          return;
        }
      }
      const bytes = new Uint8Array(memory(), at, length);
      if (stream === 2 && length === 1 && bytes[0] === 0) {
        report = "";
        return;
      }
      const text = decoders[stream].decode(bytes, { stream: true });
      if (stream === 2 && report !== undefined) report += text;
      else if (text) write(stream, text);
    },
    left: () => input.length - read,
  };
  const wasi = {
    fd_read: (_fd: number, at: number, count: number, out: number) => {
      let total = 0;
      for (let i = 0; i < count; i++) {
        const to = view().getUint32(at + i * 8, true);
        const wanted = view().getUint32(at + i * 8 + 4, true);
        const part = input.subarray(read, read + wanted);
        if (part.length < wanted && part.length === 0) {
          pastEnd = true;
          atEnd?.();
        }
        new Uint8Array(memory(), to, part.length).set(part);
        read += part.length;
        total += part.length;
      }
      view().setUint32(out, total, true);
      return 0;
    },
    fd_write: () => NOT_SUPPORTED,
    proc_exit: (status: number) => {
      throw new Exit(status);
    },
    clock_time_get: (clock: number, _precision: bigint, out: number) => {
      const now = clock === 0 ? Date.now() : performance.now();
      view().setBigInt64(out, BigInt(Math.round(now * 1e6)), true);
      return 0;
    },
    random_get: (at: number, length: number) => {
      crypto.getRandomValues(new Uint8Array(memory(), at, length));
      return 0;
    },
    environ_sizes_get: (count: number, size: number) => {
      view().setUint32(count, 1, true);
      view().setUint32(size, LOCALE.length, true);
      return 0;
    },
    environ_get: (list: number, at: number) => {
      view().setUint32(list, at, true);
      encoder.encodeInto(LOCALE, new Uint8Array(memory(), at, LOCALE.length));
      return 0;
    },
  };
  const instance = new WebAssembly.Instance(module, {
    page,
    wasi_snapshot_preview1: wasi,
    env: {
      emscripten_notify_memory_growth: () => {},
      _emscripten_system: () => -NOT_SUPPORTED,
    },
  } as unknown as WebAssembly.Imports).exports as unknown as Exports;
  forth = instance;
  instance._initialize();

  const put = (bytes: Uint8Array) => {
    const at = instance.malloc(bytes.length + 1);
    const to = new Uint8Array(memory(), at, bytes.length + 1);
    to.set(bytes);
    to[bytes.length] = 0;
    return at;
  };
  const file = (name: string, bytes: Uint8Array) =>
    instance.put_file(put(encoder.encode(name)), put(bytes), bytes.length);
  file("/gforth.fi", image);
  for (const [name, text] of Object.entries(library)) file(name, encoder.encode(text));
  file("main.fs", encoder.encode(source));

  const depth = instance.emscripten_stack_get_current();
  let ended: number | undefined;
  let go = () => instance.run(watch ? 1 : 0);
  while (ended === undefined) {
    try {
      ended = go();
    } catch (error) {
      if (error instanceof Exit) ended = error.status;
      else if (error instanceof WebAssembly.RuntimeError) {
        const thrown = /unrepresentable|overflow/i.test(error.message)
          ? OUT_OF_RANGE
          : INVALID_ADDRESS;
        // The C stack stays where the trap left it.
        instance._emscripten_stack_restore(depth);
        go = () => instance.resume(thrown);
      } else ended = DAMAGED << 24;
    }
  }
  // A character the program did not finish.
  for (const stream of [1, 2] as const) {
    const rest = decoders[stream].decode();
    if (rest) write(stream, rest);
  }

  if (ended === LEFT) return { left: true, stack: [], floats: [] };
  const failed = (failure: Failure) => ({ failure, left: false, stack: [], floats: [] });
  const line = (ended & 0xffffff) - 1;
  const how = ended >>> 24;
  if (how === DAMAGED)
    return failed({ message: "the program has damaged Gforth's own memory", calls: [] });
  if (how === EARLY) {
    const message = "the program ended here: a word dropped its own return address";
    return failed({ message, at: wholeLine(source, line), calls: [] });
  }
  if (how === IN_A_DEFINITION) {
    const begins = /(?:^|\s):(?:noname)?(?:\s|$)/i;
    const last = source.split("\n").findLastIndex((text) => begins.test(text));
    const message = "the definition has no `;`";
    return failed({ message, at: wholeLine(source, last < 0 ? line : last), calls: [] });
  }
  if (how === 0 && !report) return failed({ message: endedWith(ended), calls: [] });
  if (how !== AT_THE_END) {
    const failure = failureOf(report ?? "", source);
    // Gforth takes the end of the input for an error of the system with the number 0.
    if (failure.message === "error #-512" && pastEnd)
      failure.message = "the program reads more than the input holds";
    if (!failure.at && how === FAILED && line >= 0) failure.at = wholeLine(source, line);
    return failed(failure);
  }
  // A byte 0 the program wrote itself.
  if (report) write(2, report);
  return { left: false, stack: cells(instance.stack_top()), floats: reals(instance.float_top()) };
}

/** A line, or the last one before it that has text. */
function wholeLine(source: string, last: number): Place {
  const lines = source.split("\n").slice(0, last + 1);
  const line = Math.max(
    lines.findLastIndex((text) => text.trim()),
    0,
  );
  const text = lines[line]?.trimEnd() ?? "";
  return { line, from: text.length - text.trimStart().length, to: text.length };
}

/**
 * Gforth's report of an error: the files it was in, the last of them with the
 * reason, that line with the word between `>>>` and `<<<`, and the calls, each
 * with its place.
 *
 *     in file included from *args*:2:1:
 *     main.fs:3:1: error: Division by zero
 *     >>>AVERAGE<<< .
 *     Backtrace:
 *     main.fs:1:25:                       0 $31639C /
 */
export function failureOf(report: string, source: string): Failure {
  const [said = "", trace = ""] = report.split("\nBacktrace:");
  const [, file, given, word] =
    /^(\S.*?):-?\d+:-?\d+: error: (.*(?:\n(?!.*>>>).*)*)(?:\n.*?>>>([\s\S]*?)<<<)?/m.exec(said) ??
    [];
  // The place in the program: of a string of `EVALUATE`, the word that evaluates it.
  // A line or a column 0 is none.
  const place = [...said.matchAll(/main\.fs:([1-9]\d*):([1-9]\d*):/g)].at(-1);
  const at = place && wordAt(source, place);

  // Without a place, the reason is the last line.
  const last = said.trim().split("\n").at(-1) ?? "";
  let message = (given ?? last.replace(/^uncaught exception: /, "")).trim() || "an unknown error";
  // The lines of the text before the error follow.
  if (file === "*evaluated string*") message = message.replace(/\n.*/s, "");
  if (message === "Undefined word" && word) message += `: ${word}`;
  // The word as the program has it: Gforth's `/` calls itself `/f`.
  const calls = [...trace.matchAll(/^main\.fs:([1-9]\d*):([1-9]\d*):\s+\d+ \$/gm)].map((call) => {
    const { line, from, to } = wordAt(source, call);
    return { line, word: (source.split("\n")[line] ?? "").slice(from, to) };
  });
  return { message, ...(at ? { at } : {}), calls };
}

/** The word at a line and a column of Gforth's, both from 1. */
function wordAt(source: string, [, row, column]: RegExpExecArray): Place {
  const line = Number(row) - 1;
  const text = source.split("\n")[line] ?? "";
  const from = characterAt(text, Number(column) - 1);
  const to = from + (/^\S*/.exec(text.slice(from))?.[0].length ?? 0);
  if (to > from) return { line, from, to };
  // At a line's end, where a name is missing: the word before.
  if (text.trim()) return { line, from: text.search(/\S+\s*$/), to: text.trimEnd().length };
  return wholeLine(source, line);
}

/** The character at byte `offset` of a line, which is how Gforth counts. */
const characterAt = (line: string, offset: number): number =>
  new TextDecoder().decode(new TextEncoder().encode(line).subarray(0, offset)).length;
