/**
 * The worker a program runs in. Each run has one of its own (./execute.ts), which starts with
 * runtime.js, ClojureScript's libraries, and ends with the run: whatever the program changes,
 * JavaScript's own types included, no other run sees.
 *
 * It takes one program and runs it form after form. The run ends when the last form has run, the
 * promise it gave has settled and the timeouts the program set have fired, and at the latest
 * `SETTLE_MS` after the last form. What still waits is dropped. An error ends the run at once: a
 * form's, a timer's, or that of a promise nothing handles.
 */
import { gatherPrints, type Printed } from "../gather.ts";
import type { Table } from "../javascript/table.ts";
import { type Failed, type Loaded, newInstance, type Unit } from "./instance.ts";
import { newWorld } from "./world.ts";

/** What the worker is sent, once. */
export interface Job {
  units: Unit[];
  argv: string[];
  input: string;
  /** The file of a page's tests, which run once the forms have. */
  tests?: string;
}

/** A place in the code of a unit, which is named by its number. Lines and columns count from 0. */
export interface Call {
  unit: number;
  line: number;
  column: number;
}

/** An error, as it is told. */
export interface Told {
  message: string;
  /** The data of an `ex-info`, printed. */
  data?: string | null;
  /** The calls it came through, the innermost first. */
  calls: Call[];
}

/** The error that ended a program. */
export interface Stop extends Told {
  /** Its cause, and that one's, as far as they go. */
  causes?: Told[];
  /** The unit that ran last, for an error that says nothing of its place. */
  last?: number;
}

/** Why a test failed. */
export type Judged = Omit<Failed, "error"> & { error?: Told };

/** What it sends: what the program prints, and the tables of `console.table`, each test's name and why it failed, then how it ended. */
export type Said =
  | { printed: Printed[] }
  /** It asked for a line, and there is none left. */
  | "at end"
  | { table: Table }
  | { begin: string }
  | { judged: Judged[] }
  | { value: string | null }
  | { stop: Stop };

/** As many causes are told. */
const MOST_CAUSES = 10;

/** How long a run goes on for what the program left waiting, as in the JavaScript package. */
const SETTLE_MS = 15_000;

const scope = globalThis as unknown as EventTarget & { postMessage(said: Said): void };

const { print, flush } = gatherPrints((printed) => scope.postMessage({ printed }));

let failure: { error: unknown } | undefined;
/** Hears of the first failure. */
let broken = () => {};
const failed = (error: unknown) => {
  failure ??= { error };
  broken();
};
scope.addEventListener("error", (event) => {
  event.preventDefault();
  failed((event as ErrorEvent).error);
});
scope.addEventListener("unhandledrejection", (event) => {
  event.preventDefault();
  failed((event as PromiseRejectionEvent).reason);
});

function tried<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

async function run({ units, argv, input, tests }: Job): Promise<Said> {
  if (input !== "") lines.push(...input.replace(/\r?\n$/, "").split(/\r?\n/));
  runtime.prepare(
    (text) => print("stdout", text),
    (text) => print("stderr", text),
    argv,
  );
  for (const { namespace } of units) if (namespace) instance.enter(namespace);

  let loaded: Loaded | undefined;
  let current: Unit | undefined;
  // The error is the program's own value, so reading its message or its stack can fail in turn.
  const tell = (error: unknown): Told => ({
    ...(tried(() => runtime.describe(error)) ?? { message: "An error that cannot be printed" }),
    calls: (tried(() => loaded?.trace(error)) ?? []).map((c) => ({
      ...c,
      unit: units.indexOf(c.unit),
    })),
  });
  const stopped = (error: unknown): Said => {
    const causes: Told[] = [];
    const seen = new Set([error]);
    let cause = tried(() => runtime.cause(error));
    while (cause != null && causes.length < MOST_CAUSES) {
      if (seen.has(cause)) {
        causes.push({ message: "[Circular]", calls: [] });
        break;
      }
      seen.add(cause);
      causes.push(tell(cause));
      const last = cause;
      cause = tried(() => runtime.cause(last));
    }
    return {
      stop: {
        ...tell(error),
        ...(causes.length > 0 ? { causes } : {}),
        ...(current ? { last: units.indexOf(current) } : {}),
      },
    };
  };
  try {
    loaded = await instance.load(units);
    let value: unknown;
    for (const [i, form] of loaded.functions.entries()) {
      current = loaded.units[i];
      value = form();
    }
    if (tests !== undefined) {
      const at = (namespace: string, name: string) =>
        [...namespace.split("."), name].reduce<unknown>(
          (object, part) => (object as Record<string, unknown> | undefined)?.[part],
          instance.global,
        );
      const inTests = loaded.units.flatMap((unit) =>
        unit.file === tests ? (unit.tests ?? []) : [],
      );
      // One that is defined twice is the later one, and one in a branch that did not run is none.
      const defined = [...new Set(inTests.map((names) => at(...names)))].filter(
        (test) => test !== undefined,
      );
      const judged = (failures: Failed[]) =>
        scope.postMessage({
          judged: failures.map(({ error, ...failed }) => ({
            ...failed,
            ...(error === undefined ? {} : { error: tell(error) }),
          })),
        });
      await new Promise<void>((resolve) => {
        broken = resolve;
        runtime.judge(defined, at, (begin) => scope.postMessage({ begin }), judged, resolve);
      });
      return failure ? stopped(failure.error) : { value: null };
    }
    const last = loaded.units.at(-1);
    const shown = last?.name || last !== units.at(-1) ? null : runtime.show(value);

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
    const tick = (ms: number) =>
      new Promise<void>((resolve) => {
        flush();
        setTimeout(resolve, ms);
      });
    const waits = () => world.timeouts() > 0 || !settled;
    const deadline = performance.now() + SETTLE_MS;
    // Promise jobs run before the first tick ends.
    await tick(0);
    while (waits() && !failure && performance.now() < deadline) await tick(5);
    await tick(0);
    if (failure) return stopped(failure.error);
    if (waits())
      print(
        "stderr",
        `The run ended ${SETTLE_MS / 1000} s after the program, with ${settled ? "a timer" : "a promise"} still waiting.\n`,
      );
    else if (world.intervals() > 0)
      print("stderr", "The run ended with an interval still set, which it does not wait for.\n");
    return { value: shown };
  } catch (error) {
    return stopped(error);
  }
}

// Chromium's stacks have 10 lines otherwise, which a few lazy sequences fill.
(Error as { stackTraceLimit?: number }).stackTraceLimit = 200;
// Ready before the program comes: the worker is started ahead of it.
const lines: string[] = [];
let told = false;
const table = (table: Table) => {
  flush();
  scope.postMessage({ table });
};
const world = newWorld({
  out: { print, table },
  lines,
  atEnd: () => {
    if (told) return;
    told = true;
    flush();
    scope.postMessage("at end");
  },
  // Nothing prints before the instance is there.
  printed: (value) => runtime.printed(value),
  failed,
});
const { runtime, ...instance } = newInstance(world.given);

scope.addEventListener(
  "message",
  async (event) => {
    const said = await run((event as MessageEvent<Job>).data);
    flush();
    scope.postMessage(said);
  },
  { once: true },
);
