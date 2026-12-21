/**
 * Runs a program built for Go's js port (`GOOS=js GOARCH=wasm`) as a process: its arguments,
 * environment, files (./files.ts), standard streams and exit code. Go's own `wasm_exec.js`, which
 * ./build.ts puts before each worker, defines `Go`, the glue of the port; this is the use of it
 * that `lib/wasm/wasm_exec_node.js` is under Node.js.
 *
 * Several may run at once, each while the others wait: the port finds its system on `globalThis`,
 * which is therefore set at each entry into a program.
 */
import type { Files, Stdio } from "./files.ts";

/** The part of `wasm_exec.js`'s class used here. */
interface Glue {
  argv: string[];
  env: Record<string, string>;
  exit: (code: number) => void;
  exited: boolean;
  importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
  _resume(): void;
  _pendingEvent: { id: number } | null;
  _scheduledTimeouts: Map<number, ReturnType<typeof setTimeout>>;
}

const scope = globalThis as unknown as Record<"fs" | "process" | "path", unknown> & {
  Go: new () => Glue;
};

export interface Process {
  module: WebAssembly.Module;
  /** The program's name, then its arguments. */
  argv: string[];
  env?: Record<string, string>;
  files: Files;
  cwd: string;
  stdio: Stdio;
  /**
   * Whether every event the program can wait for is its own timer or a read of standard input. Then,
   * with neither pending, its goroutines wait for each other for ever, and Go's runtime is told:
   * it ends the program with "all goroutines are asleep - deadlock!". Under Node.js the glue tells
   * it when the event loop is empty; a worker's never is.
   */
  alone: boolean;
  /** Aborted, the process is abandoned where it waits. */
  signal?: AbortSignal;
}

/** How long a program waits for nothing before the runtime is told, in ms. */
const DEADLOCK_MS = 20;

/** The exit code of a program the WebAssembly engine stopped, as the runtime's own fatal errors. */
const FATAL = 2;

/** Whether the engine ran out of stack: a RangeError, but an InternalError in Firefox. */
const isTooDeep = (error: Error): boolean =>
  error instanceof RangeError || error.name === "InternalError";

/** Runs a process to its end; its exit code. */
export async function run(process: Process): Promise<number> {
  const { files, cwd, stdio, signal } = process;
  let reading = 0;
  const system = files.system(
    {
      write: stdio.write,
      read: async (max) => {
        reading++;
        try {
          return await stdio.read(max);
        } finally {
          reading--;
        }
      },
    },
    cwd,
  );
  const enter = () => Object.assign(scope, system);

  const go = new scope.Go();
  go.argv = process.argv;
  go.env = process.env ?? {};
  let code = 0;
  go.exit = (status) => {
    code = status;
  };

  // The program runs in turns: its start, then each event. An exception of the engine's in any of
  // them (a trap, its stack used up) ends the process.
  let stop: (error: unknown) => void = () => {};
  const stopped = new Promise<never>((_, reject) => {
    stop = reject;
  });
  stopped.catch(() => {});
  let over = false;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const rest = () => {
    clearTimeout(idle);
    if (!process.alone || go.exited || reading > 0 || go._scheduledTimeouts.size > 0) return;
    idle = setTimeout(() => {
      if (go.exited || reading > 0 || go._scheduledTimeouts.size > 0) return;
      go._pendingEvent = { id: 0 };
      go._resume();
    }, DEADLOCK_MS);
  };
  const resume = go._resume.bind(go);
  go._resume = () => {
    try {
      enter();
      if (!over && !go.exited) resume();
    } catch (error) {
      over = true;
      stop(error);
    }
    // The glue's timer asks again until its event is taken; no one takes it any more.
    if (over || go.exited) go._scheduledTimeouts.clear();
    else rest();
  };
  const abort = () => stop(signal?.reason);
  signal?.addEventListener("abort", abort);

  try {
    signal?.throwIfAborted();
    const instance = await WebAssembly.instantiate(process.module, go.importObject);
    enter();
    const ended = go.run(instance);
    rest();
    await Promise.race([ended, stopped]);
    return code;
  } catch (error) {
    if (signal?.aborted || !(error instanceof Error)) throw error;
    const text = isTooDeep(error)
      ? "stack overflow: the calls are deeper than this browser allows"
      : error.message;
    stdio.write(2, new TextEncoder().encode(`fatal error: ${text}\n`));
    return FATAL;
  } finally {
    over = true;
    clearTimeout(idle);
    for (const timer of go._scheduledTimeouts.values()) clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
