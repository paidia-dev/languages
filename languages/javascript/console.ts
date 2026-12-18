/**
 * The console a program prints through, in the run worker (./execute.ts): `log`, `info`, `debug`, `dir` and `table` to stdout,
 * `warn`, `error`, `trace` and a failed `assert` to stderr, `group` indenting what follows.
 * The arguments print as Node.js prints them (./inspect.ts).
 */
import { format, inspect } from "./inspect.ts";

export type Stream = "stdout" | "stderr";
export type Print = (stream: Stream, text: string) => void;

/** Replaces the console's methods with ones that print through `print`; answers what puts them back. */
export function captureConsole(print: Print): () => void {
  const scope = globalThis as unknown as { console: Record<string, unknown> };
  const saved = { ...scope.console };
  let indent = "";
  const write = (stream: Stream, text: string) =>
    print(stream, `${indent === "" ? text : text.replace(/^/gm, indent)}\n`);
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
  Object.assign(scope.console, methods);
  return () => Object.assign(scope.console, saved);
}
