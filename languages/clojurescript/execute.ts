/**
 * Runs a compiled program in an instance of its own (./instance.ts), form after form.
 *
 * The run ends when the last form has run, the promise it gave has settled and the timeouts the
 * program set have fired, and at the latest `SETTLE_MS` after the last form. What still waits is
 * dropped, and what it would print. An error ends the run at once: a form's, a timer's, or that of
 * a promise nothing handles.
 */
import type { Print } from "../javascript/console.ts";
import type { Program } from "./engine.ts";
import { type Loaded, newInstance } from "./instance.ts";
import { newWorld, SETTLE_MS } from "./world.ts";

/** A place of the program. Lines and columns count from 1, hidden lines from 0 down. */
export interface Place {
  file: string;
  line: number;
  column: number;
}

/** An error that ended a program. */
export interface Failure extends Partial<Place> {
  message: string;
  /** The data of an `ex-info`, printed. */
  data?: string | null;
  /** The program's calls it came through, the innermost first, each with the definition it is in. */
  calls: (Place & { name: string | null })[];
}

export interface Given {
  argv: string[];
  input: string;
  print: Print;
  signal: AbortSignal;
}

/** The runs that wait for a promise or a timer: an unhandled rejection is one of theirs. */
let running = 0;

export async function execute(
  program: Program,
  { argv, input, print, signal }: Given,
): Promise<{ value?: string | null; error?: Failure }> {
  let ended = false;
  let failure: { error: unknown } | undefined;
  const failed = (error: unknown) => {
    failure ??= { error };
  };
  const world = newWorld((stream, text) => ended || print(stream, text), input, failed);
  const { runtime, ...instance } = newInstance(world.given);
  runtime.prepare(
    (text) => ended || print("stdout", text),
    (text) => ended || print("stderr", text),
    argv,
  );
  for (const { namespace } of program.units) if (namespace) instance.enter(namespace);

  let loaded: Loaded | undefined;
  /** The form that ran last, for an error that says nothing of its place. */
  let current: Loaded["units"][number] | undefined;
  const onRejection = (event: Event) => {
    const { reason } = event as PromiseRejectionEvent;
    if (running > 1 && !loaded?.trace(reason).length) return;
    event.preventDefault();
    failed(reason);
  };

  const describe = (error: unknown): Failure => {
    const calls = (loaded?.trace(error) ?? []).flatMap(({ unit, line, column }) => {
      const place = program.place(unit, line, column) ?? unit;
      return place.line && place.column && unit.file
        ? [{ name: unit.name ?? null, file: unit.file, line: place.line, column: place.column }]
        : [];
    });
    const { file, line, column } = calls[0] ?? current ?? {};
    return {
      ...runtime.describe(error),
      ...(file && line && column ? { file, line, column } : {}),
      calls,
    };
  };

  running++;
  globalThis.addEventListener("unhandledrejection", onRejection);
  try {
    loaded = await instance.load(program.units);
    let value: unknown;
    for (const [i, form] of loaded.functions.entries()) {
      current = loaded.units[i];
      value = form();
      // Nothing else sees a promise that a form gives and no name keeps. The frame takes an unhandled
      // rejection for a fault of the worker's and restarts it, so none is left to it where it can be.
      if (value instanceof Promise && !current?.name) value.then(undefined, failed);
    }
    const last = loaded.units.at(-1);
    const shown = last?.name || last !== program.units.at(-1) ? null : runtime.show(value);

    let settled = !(value instanceof Promise);
    if (value instanceof Promise) {
      const done = () => {
        settled = true;
      };
      value.then(done, (error) => {
        done();
        failed(error);
      });
    }
    const tick = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
    const deadline = performance.now() + SETTLE_MS;
    // Promise jobs run before the first tick ends.
    await tick(0);
    while (
      (world.waiting() > 0 || !settled) &&
      !failure &&
      !signal.aborted &&
      performance.now() < deadline
    )
      await tick(5);
    await tick(0);
    if (failure) return { error: describe(failure.error) };
    if ((world.waiting() > 0 || !settled) && !signal.aborted)
      print(
        "stderr",
        `The run ended ${SETTLE_MS / 1000} s after the program, with ${settled ? "a timer" : "a promise"} still waiting.\n`,
      );
    return { value: shown };
  } catch (error) {
    return { error: describe(error) };
  } finally {
    ended = true;
    running--;
    world.stop();
    globalThis.removeEventListener("unhandledrejection", onRejection);
  }
}
