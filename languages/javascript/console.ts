/**
 * The console a program prints through, in the run worker (./execute.ts) and in each worker the
 * program starts (./worker-prelude.ts): `log`, `info`, `debug` and `dir` to stdout, `table` as a table,
 * `warn`, `error`, `trace` and a failed `assert` to stderr, `group` indenting what follows.
 * The arguments print as Node.js prints them (./inspect.ts).
 */
import { allowance } from "../gather.ts";
import { format, inspect } from "./inspect.ts";
import { type Table, tableOf, textOf } from "./table.ts";

export type Stream = "stdout" | "stderr";
/** `false` says that the run is over (`print` of `serve()`): the program's console then throws. */
export type Print = (stream: Stream, text: string) => unknown;

/** Where a console writes. */
export interface Out {
  print: Print;
  table(table: Table): unknown;
}

/** So many tables go at once, and more as time passes: the host ends a run that sends without measure. */
const QUICK_TABLES = 200;

/**
 * The key of the messages a program's worker sends its run (./worker-prelude.ts): a line of
 * its console, or that it closed itself. The run takes them before the program's listeners.
 */
export const ENVELOPE = "paidia:worker";

export type Envelope =
  | { [ENVELOPE]: { stream: Stream; text: string } }
  | { [ENVELOPE]: { table: Table } }
  | { [ENVELOPE]: { closed: true } };

export function isEnvelope(data: unknown): data is Envelope {
  return typeof data === "object" && data !== null && ENVELOPE in data;
}

/**
 * The console's methods, printing through `out`. `printed` gives the text of a value that the program's
 * language prints in its own way (ClojureScript's), and any other as it is.
 */
export function consoleOf(
  out: Out,
  printed: (value: unknown) => unknown = (value) => value,
): Record<string, (...args: unknown[]) => void> {
  const may = allowance(QUICK_TABLES);
  let indent = "";
  const goOn = (taken: unknown) => {
    // A program that prints in a loop after a Stop ends at its next line.
    if (taken === false) throw new Error("The run was stopped");
  };
  const write = (stream: Stream, text: string) =>
    goOn(out.print(stream, `${indent === "" ? text : text.replace(/^/gm, indent)}\n`));
  const text = (args: unknown[]): string => {
    const told = args.map(printed);
    // A value printed first is no format for the rest.
    return format(Object.is(told[0], args[0]) ? told : ["%s", ...told]);
  };
  const methods: Record<string, (...args: unknown[]) => void> = {
    log: (...a) => write("stdout", text(a)),
    info: (...a) => write("stdout", text(a)),
    debug: (...a) => write("stdout", text(a)),
    dir: (value) =>
      write("stdout", Object.is(printed(value), value) ? inspect(value) : text([value])),
    table: (data, only) => {
      const told = printed(data);
      if (Object(told) !== told) return write("stdout", text([data]));
      const names = Array.isArray(only) ? only.map(String) : undefined;
      const { table, left } = tableOf(told as object, names, printed);
      if (may()) goOn(out.table(table));
      else write("stdout", textOf(table));
      if (left !== undefined) write("stdout", `... ${left}`);
    },
    warn: (...a) => write("stderr", text(a)),
    error: (...a) => write("stderr", text(a)),
    trace: (...a) => write("stderr", `Trace${a.length > 0 ? `: ${text(a)}` : ""}`),
    assert: (condition, ...a) => {
      if (!condition)
        write("stderr", a.length > 0 ? `Assertion failed: ${text(a)}` : "Assertion failed");
    },
    group: (...a) => {
      if (a.length > 0) write("stdout", text(a));
      indent += "  ";
    },
    groupEnd: () => {
      indent = indent.slice(2);
    },
  };
  methods["groupCollapsed"] = methods["group"] as (typeof methods)[string];
  return methods;
}

/** Replaces the console's methods with ones that print through `out`; answers what puts them back. */
export function captureConsole(out: Out): () => void {
  const scope = globalThis as unknown as { console: Record<string, unknown> };
  const saved = { ...scope.console };
  Object.assign(scope.console, consoleOf(out));
  return () => Object.assign(scope.console, saved);
}
