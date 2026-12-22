/**
 * Runs a linked program (TeaVM's WebAssembly) once, in an instance of its own: what it prints,
 * its standard input and arguments, the places of its exceptions, and how it ends. A program
 * ends as in Java, when all its threads have but daemons, also after an exception in `main`:
 * TeaVM's threads take turns on this worker's event loop, and TeaVM says when only daemons are
 * left. It ends too when no thread has a turn to come, where Java waits for ever. A thread that
 * reads input the reader has yet to type waits the same way, and `ask` gets the line. Other
 * programs run meanwhile: all a run has is in its call of `runProgram`, and its `signal` stops
 * it alone.
 */
import { load } from "teavm-runtime";
import { LAUNCHER } from "./launcher.ts";
import type { Place } from "./sources.ts";

export type Stream = "stdout" | "stderr";

export type Outcome =
  | { ended: "returned" }
  | { ended: "exit"; code: number }
  /** An exception left `main`: the launcher (./launcher.ts) printed it. */
  | { ended: "threw" }
  /** The browser stopped the program, by its limit of the stack or of memory. */
  | { ended: "stopped"; error: unknown };

export interface ProgramInput {
  stdin: string;
  argv: string[];
  /**
   * Asks for a line once `stdin` is read, with what the program printed last on its line; `null`
   * is the end of the input. Without it the input ends with `stdin`.
   */
  ask?: ((prompt: string) => Promise<string | null>) | undefined;
  /** The file and the line that an exception's stack shows for those of a class file. */
  place: (file: string, line: number) => Place;
  /** Stops the program: `runProgram` rejects, and no thread of it has another turn. */
  signal: AbortSignal;
}

/** A frame of a stack as TeaVM's runtime reads it from the program's debug information. */
interface Frame {
  className: string;
  method: string;
  file: string | null;
  line: number;
}

/** TeaVM's reader of the places in a program's debug information, a module of its own. */
interface Deobfuscator {
  createForModule(module: WebAssembly.Module): { deobfuscate(addresses: number[]): Frame[] } | null;
}

let deobfuscator: Promise<Deobfuscator> | undefined;

/**
 * The addresses of the calls on this worker's stack, where the browser names them (WebKit does
 * not). One is added, which is still inside the call: where several places begin at an address
 * (the end of an inlined method, and the next one), TeaVM's search takes any of them.
 */
const addresses = () =>
  [...(new Error().stack ?? "").matchAll(/:wasm-function\[\d+\]:0x([\da-f]+)/g)].map(
    ([, address]) => Number.parseInt(address as string, 16) + 1,
  );

/** A frame of TeaVM's own, or of what every exception does as it is made. */
const helps = (frame?: Frame) =>
  /^org\.teavm\.|^java\.lang\.Throwable$/.test(frame?.className ?? "");

const constructs = (frame?: Frame) => frame?.method === "<init>";

/**
 * A stack as Java shows it, of an exception of the class `thrown`: it begins where that was made,
 * after its constructors (which TeaVM may have inlined), and ends before what started the thread;
 * TeaVM's own frames, some of which stand for a lambda's call, are left out. A file of its
 * library is named after the class with a T before it (`TArrayList.java`).
 */
export function ownFrames(frames: Frame[], thrown: string | null, place: ProgramInput["place"]) {
  const making = frames.findIndex((f) => !constructs(f) && !helps(f));
  let from = 1 + frames.slice(0, making).findIndex((f) => constructs(f) && f.className === thrown);
  const isParent = (f?: Frame) =>
    constructs(f) && /^java\..*(?:Exception|Error)$/.test(f?.className ?? "");
  while (helps(frames[from]) || isParent(frames[from])) from++;
  const shown: Frame[] = [];
  // Its fields are of the runtime's own object: `{ ...frame }` has none of them.
  for (const { className, method, file, line } of frames.slice(from)) {
    if (className.startsWith("org.teavm.") || className.endsWith(LAUNCHER)) break;
    if (className === "java.lang.Thread" && method === "runThread") break;
    if (/\$lambda\$_\d+_\d+$/.test(className)) continue;
    const at =
      file === null
        ? { file, line }
        : /^javax?\./.test(className)
          ? { file: file.replace(/^T(?=[A-Z])/, ""), line }
          : place(file, line);
    shown.push({ className, method, file: at.file, line: at.line });
  }
  return shown;
}

/** This many lines are shown one by one: a program that then never ends has shown them. */
const FIRST_LINES = 200;

/** Collects the characters a program prints, one call each, into texts. */
export function printer(print: (stream: Stream, text: string) => void, now = performance.now) {
  const units = new Uint16Array(16384);
  let used = 0;
  let current: Stream = "stdout";
  let printed = Number.NEGATIVE_INFINITY;
  let lines = 0;
  /** What stands on the last line of stdout, without a line feed: where a program asks. */
  let line = "";
  const say = (said: string) => {
    if (current === "stdout") line = (line + said).slice(-1000).split("\n").at(-1) ?? "";
    print(current, said);
  };
  const flush = () => {
    if (used === 0) return;
    const said = String.fromCharCode(...units.subarray(0, used));
    used = 0;
    printed = now.call(performance);
    say(said);
  };
  const late = () => now.call(performance) - printed > 40;
  return {
    put(stream: Stream, unit: number) {
      if (stream !== current) {
        flush();
        current = stream;
      }
      units[used++] = unit;
      // The first lines at once; then every 40 ms, also in the middle of a line.
      const due = unit === 10 ? lines++ < FIRST_LINES || late() : used % 256 === 0 && late();
      // Not between the two units of one character.
      const half = (unit & 0xfc00) === 0xd800;
      if (used === units.length || (!half && (due || used === units.length - 1))) flush();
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
  { stdin, argv, ask, place, signal }: ProgramInput,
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
  /** Whether an exception left `main`. The other threads go on. */
  let threw = false;
  let onlyDaemons = false;
  const turn = (run: () => void) => {
    if (over) return;
    try {
      run();
    } catch (error) {
      if (
        error instanceof WebAssembly.RuntimeError ||
        error instanceof RangeError ||
        // Firefox's, of a stack that ran over.
        (error as Error | null)?.name === "InternalError"
      )
        end({ ended: "stopped", error });
      threw = true;
    }
    // What it printed so far, before it waits: a line may be unfinished.
    if (!over) out.flush();
    if (turns.size === 0 || onlyDaemons) end({ ended: threw ? "threw" : "returned" });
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
  deobfuscator ??= load("deobfuscator.wasm").then((m) => m.exports as unknown as Deobfuscator);
  const { createForModule } = await deobfuscator;
  let places: ReturnType<Deobfuscator["createForModule"]> | undefined;
  const app = await load(module, {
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
          // Not a turn: only daemon threads are left (modules/languages/_java/library/daemons.patch).
          if (id === -1) onlyDaemons = true;
          clearTimeout(turns.get(id));
          turns.delete(id);
        },
      };
      Object.assign(imports["teavm"] as Record<string, unknown>, {
        takeStackTrace(thrown: string | null) {
          const calls = addresses();
          return {
            getStack() {
              places ??= calls.length > 0 ? createForModule(app.module) : null;
              return ownFrames(places?.deobfuscate(calls) ?? [], thrown, place);
            },
          };
        },
      });
    },
  });
  turn(() => (app.exports as { main(args: string[]): void }).main(argv));
  const result = await outcome;
  out.flush();
  return result;
}
