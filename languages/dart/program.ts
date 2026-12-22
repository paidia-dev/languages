/**
 * The worker a program runs in. Each run has one of its own (./execute.ts), which ends with it: a
 * timer that still waits, or whatever else the program left, is gone with the worker.
 *
 * It gives the program what a computer's process has (`dartHost`, which the patched libraries of
 * modules/languages/_dart/libraries.patch call): standard output, error and input, an exit code, and a
 * stack trace in Dart's own lines. The run ends as a Dart process does: when `main` has returned
 * and no timer waits, at `exit`, or at an error that nothing caught.
 */
import { importModule } from "../javascript/module.ts";
import { own, trace } from "./places.ts";
import { reader, type SourceMap } from "./stack.ts";
import { setBase } from "./world.ts";

declare const __DART_VERSION__: string;

export type Stream = "stdout" | "stderr";

/** What the worker is sent, once. */
export interface Job {
  /** The compiled program, the JavaScript module that starts it, and its source map. */
  wasm: Uint8Array;
  js: string;
  map: string;
  /** How many of the document's first lines are not the reader's. */
  hidden: number;
  argv: string[];
  input: string;
}

/** A text of one stream. */
export interface Print {
  stream: Stream;
  text: string;
}

/** What it sends: what the program prints, in its order, then how it ended. */
export type Said =
  | Print[]
  | { exit: number }
  /** An error nothing caught, in Dart's words, and its trace. */
  | { error: string; trace: string };

/** What dart2wasm's JavaScript module exports. */
interface Compiled {
  compile(wasm: Uint8Array): Promise<{
    instantiate(imports: object): Promise<{ invokeMain(...argv: string[]): void }>;
  }>;
}

const scope = globalThis as unknown as EventTarget & {
  postMessage(said: Said): void;
  setTimeout(handler: () => void, ms?: number): number;
  clearTimeout(id?: number): void;
  setInterval(handler: () => void, ms?: number): number;
  clearInterval(id: number): void;
  queueMicrotask(task: () => void): void;
  dartPrint(line: string): void;
  dartHost: object;
};

/** The browser's own: the program's are below. */
const { setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask } = scope;

/**
 * The rule of the framework's `print`, which cannot reach this worker: the first writes are sent as
 * they come, then one message each `HOLD_MS`, which earns one write back. What waits is sent by a
 * timer, or by the next write of a program that never waits.
 */
const QUICK_WRITES = 500;
const HOLD_MS = 40;

let ended = false;
let held: Print[] = [];
let left = QUICK_WRITES;
let counted = performance.now();
let timer: number | undefined;
const flush = () => {
  if (held.length > 0) scope.postMessage(held);
  held = [];
};
const due = () => {
  const now = performance.now();
  left = Math.min(QUICK_WRITES, left + (now - counted) / HOLD_MS);
  counted = now;
  clearTimeout(timer);
  timer = undefined;
  if (left < 1) timer = setTimeout(due, HOLD_MS);
  else if (held.length > 0) {
    left--;
    flush();
  }
};
const print = (stream: Stream, text: string) => {
  if (ended || text === "") return;
  const last = held.at(-1);
  if (last?.stream === stream) last.text += text;
  else held.push({ stream, text });
  if (timer === undefined || performance.now() - counted >= HOLD_MS) due();
};

const end = (said: Said) => {
  if (ended) return;
  for (const stream of ["stdout", "stderr"] as const) print(stream, decoders[stream].decode());
  flush();
  ended = true;
  scope.postMessage(said);
};

/** An exit code as a computer gives it on: its lowest 8 bits. */
const status = (code: number): number => code & 0xff;

const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };

/** An error the program could not catch, since the browser threw it: of the stack, or of memory. */
function crashed(error: unknown) {
  if (ended) return;
  const { name = "", message = String(error), stack = "" } = (error ?? {}) as Partial<Error>;
  const deep = /call stack|recursion/i.test(message);
  end({
    error: deep ? "Stack Overflow" : `${name === "RuntimeError" ? "" : `${name}: `}${message}`,
    trace: calls(stack),
  });
}

let calls = (_stack: string): string => "";

/** The timers that are to fire, with what cancels each. */
const waiting = new Map<number, () => void>();
let started = false;

/** Runs one of the program's callbacks, then ends the run if nothing waits for more. */
const turn = (task: () => void) => {
  if (ended) return;
  try {
    task();
  } catch (error) {
    crashed(error);
  }
  settle();
};

const soon = new MessageChannel();
const tasks: (() => void)[] = [];
soon.port1.onmessage = () => tasks.shift()?.();
/** Runs a task after those that wait now, without the browser's least delay of a timer. */
const later = (task: () => void) => {
  tasks.push(task);
  soon.port2.postMessage(null);
};

let settling = false;
/** Ends the run, once the microtasks have run, if the program has nothing left to do. */
const settle = () => {
  if (settling || !started || waiting.size > 0) return;
  settling = true;
  later(() => {
    settling = false;
    if (waiting.size === 0) end({ exit: status(host.exitCode) });
  });
};

let timers = 0;
Object.assign(scope, {
  setTimeout: (handler: () => void, ms = 0) => {
    const id = ++timers;
    const fire = () => {
      if (waiting.delete(id)) turn(handler);
    };
    if (ms <= 0) {
      waiting.set(id, () => {});
      later(fire);
    } else {
      const real = setTimeout(fire, ms);
      waiting.set(id, () => clearTimeout(real));
    }
    return id;
  },
  setInterval: (handler: () => void, ms = 0) => {
    const id = ++timers;
    const real = setInterval(() => turn(handler), ms);
    waiting.set(id, () => clearInterval(real));
    return id;
  },
  queueMicrotask: (task: () => void) =>
    queueMicrotask(() => {
      if (ended) return;
      try {
        task();
      } catch (error) {
        crashed(error);
      }
    }),
} satisfies Partial<typeof scope>);
scope.clearTimeout = scope.clearInterval = (id) => {
  waiting.get(id)?.();
  waiting.delete(id);
  settle();
};

let input = new Uint8Array();
let read = 0;

const host = {
  /** What `Platform.version` says. */
  version: `${__DART_VERSION__} (stable) on "wasm"`,
  exitCode: 0,
  /** A write of the program to its standard output or error. */
  write: (stream: 1 | 2, bytes: Uint8Array) => {
    const name = stream === 1 ? "stdout" : "stderr";
    print(name, decoders[name].decode(bytes, { stream: true }));
  },
  /** The next byte of the input, or -1 at its end. */
  readByte: () => input[read++] ?? -1,
  /** Nothing can wait here but by counting the time. */
  sleep: (ms: number) => {
    flush();
    for (const over = performance.now() + ms; performance.now() < over; );
  },
  exit: (code: number) => {
    end({ exit: status(code) });
    // It ends what runs now. What the program does if it catches this is not seen.
    throw new Error("The program has ended");
  },
  uncaught: (error: string, trace: string) => end({ error, trace }),
  /** A stack as Dart writes it. */
  stack: (text: string | null) => calls(text ?? ""),
};
scope.dartHost = host;
scope.dartPrint = (line) => print("stdout", `${line}\n`);

async function run({ wasm, js, map, hidden, argv, input: text }: Job) {
  input = new TextEncoder().encode(text);
  const read = reader(wasm, () => JSON.parse(map) as SourceMap, own);
  calls = (stack) => trace(read(stack), hidden);
  const { compile } = (await importModule(js)).module as Compiled;
  setBase();
  const program = await (await compile(wasm)).instantiate({});
  turn(() => program.invokeMain(...argv));
  started = true;
  settle();
}

// Browsers keep only the first ten calls of a stack otherwise.
(Error as { stackTraceLimit?: number }).stackTraceLimit = 200;

scope.addEventListener(
  "message",
  (event) => void run((event as MessageEvent<Job>).data).catch(crashed),
  { once: true },
);
