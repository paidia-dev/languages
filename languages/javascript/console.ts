/**
 * The console a program prints through, in the run worker (./execute.ts) and in each worker the
 * program starts (./worker-prelude.ts): `log`, `info`, `debug`, `dir` and `table` to stdout,
 * `warn`, `error`, `trace` and a failed `assert` to stderr, `group` indenting what follows.
 * The arguments print as Node.js prints them (./inspect.ts).
 */
import { format, inspect } from "./inspect.ts";

export type Stream = "stdout" | "stderr";
/** `false` says that the run is over (`print` of `serve()`): the program's console then throws. */
export type Print = (stream: Stream, text: string) => unknown;

/**
 * The key of the messages a program's worker sends its run (./worker-prelude.ts): a line of
 * its console, or that it closed itself. The run takes them before the program's listeners.
 */
export const ENVELOPE = "paidia:worker";

export type Envelope =
  | { [ENVELOPE]: { stream: Stream; text: string } }
  | { [ENVELOPE]: { closed: true } };

export function isEnvelope(data: unknown): data is Envelope {
  return typeof data === "object" && data !== null && ENVELOPE in data;
}

/** The console's methods, printing through `print`. */
export function consoleOf(print: Print): Record<string, (...args: unknown[]) => void> {
  let indent = "";
  const write = (stream: Stream, text: string) => {
    // A program that prints in a loop after a Stop ends at its next line, as it did when `print` threw.
    if (print(stream, `${indent === "" ? text : text.replace(/^/gm, indent)}\n`) === false)
      throw new Error("The run was stopped");
  };
  const methods: Record<string, (...args: unknown[]) => void> = {
    log: (...a) => write("stdout", format(a)),
    info: (...a) => write("stdout", format(a)),
    debug: (...a) => write("stdout", format(a)),
    dir: (value) => write("stdout", inspect(value)),
    table: (...a) => write("stdout", format(a)),
    warn: (...a) => write("stderr", format(a)),
    error: (...a) => write("stderr", format(a)),
    trace: (...a) => write("stderr", `Trace${a.length > 0 ? `: ${format(a)}` : ""}`),
    assert: (condition, ...a) => {
      if (!condition)
        write("stderr", a.length > 0 ? `Assertion failed: ${format(a)}` : "Assertion failed");
    },
    group: (...a) => {
      if (a.length > 0) write("stdout", format(a));
      indent += "  ";
    },
    groupEnd: () => {
      indent = indent.slice(2);
    },
  };
  methods["groupCollapsed"] = methods["group"] as (typeof methods)[string];
  return methods;
}

/** Replaces the console's methods with ones that print through `print`; answers what puts them back. */
export function captureConsole(print: Print): () => void {
  const scope = globalThis as unknown as { console: Record<string, unknown> };
  const saved = { ...scope.console };
  Object.assign(scope.console, consoleOf(print));
  return () => Object.assign(scope.console, saved);
}
