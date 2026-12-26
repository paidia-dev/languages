/**
 * Runs a JavaScript program, an ES module in text, in the run worker of the JavaScript and
 * TypeScript packages, by importing it from a blob: URL (policy `wasm`, not `eval`).
 *
 * - **Output.** What the program prints through `console` (./console.ts) is streamed as
 *   `text/x-ansi`, stdout and stderr apart, and `console.table` as a table.
 * - **The end of a run.** The run ends when the module has run (top-level `await` included),
 *   the timeouts it set have fired and the workers it started have ended, and at the latest
 *   `SETTLE_MS` after the module ran; intervals are then cleared and workers ended.
 * - **Failures.** An exception that nothing caught (in the program or in one of its workers),
 *   an unhandled rejection and a failed import end it with `Uncaught …` on stderr and status `error`.
 *   An error is told as Node.js tells it, with the calls it came through in the reader's text
 *   (./stack.ts), and marked at the innermost. One that names no place has no mark: a value that is no
 *   error, a syntax error that only the engine finds, an exception in one of the program's workers.
 * - **Input.** `prompt` answers the next line of the input text, and `process.argv` has the arguments. No
 *   line can be waited for: `prompt` is a function that answers at once, and a worker cannot stop in it.
 * - **Files.** The files beside the code that it imports are modules of their own (./files.ts).
 * - **Workers.** `new Worker(url)` starts a classic worker from a blob: URL the program made
 *   (the frame's policy allows no other, and Chromium starts no module worker from one in the
 *   frame's opaque origin). Its script is the blob's after ./worker-prelude.ts, as one blob, so
 *   its console prints to the run's output and its `location` is that blob's URL. It ends with
 *   `terminate()` or `close()`, or with the run. A worker has the frame's policy: no network.
 *   The workers a worker starts are the browser's own, ended with it. A program that reaches
 *   the browser's own `Worker` (`Object.getPrototypeOf(Worker)`) starts one the run does not
 *   track, which lives as long as the run worker: no more than the frame allowed before.
 * - **Isolation.** Every run imports afresh and removes the globals the program added, so runs
 *   affect each other as little as possible in a worker that lives on; what a site added
 *   (./library.ts) is imported afresh too, while the run lasts. `perform` replaces the worker's
 *   `console` and timers, so one ends before the next begins, as `serve()` has them. A program that never
 *   ends is the host's timeout, which restarts the worker (the framework's
 *   docs/protocol.md §4.4).
 */
import type { Diagnostic, ProduceContext } from "@paidia/worker";
import { withoutInput } from "../ended.ts";
import { captureConsole, isEnvelope, type Out } from "./console.ts";
import { errorText, inspect } from "./inspect.ts";
import { isError, type Language } from "./language.ts";
import { type Files, filesOf, nothingAt } from "./files.ts";
import { type Import, link, type SiteModules } from "./library.ts";
import { loadUrl, moduleSpace, named } from "./module.ts";
import { Source } from "./stack.ts";

/**
 * As many calls does an error keep, where Chromium keeps ten and Safari a hundred: those in hidden code or a
 * library come before the reader's own line.
 */
const CALLS = 200;

/** How long the run waits for the timeouts and workers the program left once its module has run. */
export const SETTLE_MS = 15_000;

type Scope = typeof globalThis & Record<string, unknown>;

/** Wraps the timer functions to know which timeouts are pending; answers the functions that end the run. */
function trackTimers() {
  const scope = globalThis as unknown as Scope & Record<string, (...args: never[]) => unknown>;
  const original = {
    setTimeout: scope["setTimeout"] as typeof setTimeout,
    clearTimeout: scope["clearTimeout"] as typeof clearTimeout,
    setInterval: scope["setInterval"] as typeof setInterval,
    clearInterval: scope["clearInterval"] as typeof clearInterval,
  };
  // Browsers refuse these functions on any `this` but the global scope.
  const real = {
    setTimeout: original.setTimeout.bind(globalThis),
    clearTimeout: original.clearTimeout.bind(globalThis),
    setInterval: original.setInterval.bind(globalThis),
    clearInterval: original.clearInterval.bind(globalThis),
  };
  const timeouts = new Set<unknown>();
  const intervals = new Set<unknown>();
  Object.assign(scope, {
    setTimeout: (handler: (...a: unknown[]) => void, ms?: number, ...args: unknown[]) => {
      const id = real.setTimeout(() => {
        timeouts.delete(id);
        handler(...args);
      }, ms);
      timeouts.add(id);
      return id;
    },
    clearTimeout: (id: never) => {
      timeouts.delete(id);
      real.clearTimeout(id);
    },
    setInterval: (handler: (...a: unknown[]) => void, ms?: number, ...args: unknown[]) => {
      const id = real.setInterval(() => handler(...args), ms);
      intervals.add(id);
      return id;
    },
    clearInterval: (id: never) => {
      intervals.delete(id);
      real.clearInterval(id);
    },
  });
  return {
    real,
    pending: () => timeouts.size,
    stop: () => {
      for (const id of timeouts) real.clearTimeout(id as never);
      for (const id of intervals) real.clearInterval(id as never);
      Object.assign(scope, original);
    },
  };
}

/**
 * Puts a `Worker` in the global scope whose workers run `prelude` first and are counted;
 * answers how many are live and the function that ends them.
 */
function trackWorkers(prelude: string | undefined, out: Out) {
  const scope = globalThis as unknown as { Worker: typeof Worker; URL: typeof URL };
  const Native = scope.Worker;
  if (prelude === undefined) return { live: () => 0, stop: () => {} };
  const live = new Set<Worker>();
  // The blobs behind the program's blob: URLs, for as long as the program keeps them.
  const blobs = new Map<string, Blob>();
  const wrappers: string[] = [];
  const { createObjectURL, revokeObjectURL } = scope.URL;
  scope.URL.createObjectURL = (object: Blob | MediaSource) => {
    const url = createObjectURL.call(scope.URL, object);
    if (object instanceof Blob) blobs.set(url, object);
    return url;
  };
  scope.URL.revokeObjectURL = (url: string) => {
    blobs.delete(url);
    revokeObjectURL.call(scope.URL, url);
  };
  scope.Worker = class Worker extends Native {
    constructor(url: string | URL, options?: WorkerOptions) {
      if (options?.type === "module")
        throw new DOMException(
          'A program starts classic workers only: new Worker(url) without type: "module".',
          "NotSupportedError",
        );
      const blob = blobs.get(new URL(url, globalThis.location.href).href);
      if (blob === undefined) {
        // Not a blob: URL the program made: the browser refuses it as it would.
        super(url, options);
      } else {
        // The prelude, then the program's script, as one script: the worker loads that.
        const wrapper = createObjectURL.call(
          scope.URL,
          new Blob([prelude ?? "", "\n", blob], { type: "text/javascript" }),
        );
        wrappers.push(wrapper);
        super(wrapper, options);
      }
      live.add(this);
      // First of the worker's listeners: its envelopes never reach the program's.
      this.addEventListener("message", (event) => {
        const data: unknown = event.data;
        if (!isEnvelope(data)) return;
        event.stopImmediatePropagation();
        const message = data["paidia:worker"];
        if ("closed" in message) live.delete(this);
        else if ("table" in message) out.table(message.table);
        else out.print(message.stream, message.text);
      });
    }
    override terminate() {
      live.delete(this);
      super.terminate();
    }
  };
  return {
    live: () => live.size,
    stop: () => {
      for (const worker of live) Native.prototype.terminate.call(worker);
      live.clear();
      blobs.clear();
      scope.Worker = Native;
      scope.URL.createObjectURL = createObjectURL;
      scope.URL.revokeObjectURL = revokeObjectURL;
      for (const url of wrappers) revokeObjectURL.call(scope.URL, url);
    },
  };
}

/** What nothing caught: an error event of a worker carries its message alone. */
export type Failure = { error: unknown } | { message: string };

/** What reading an object of the program's gives, which can fail in turn. */
function tried(read: () => string): string {
  try {
    return read();
  } catch {
    return "an error that cannot be printed";
  }
}

/** A program: an ES module in text, and where it names the modules it imports. */
export interface Program {
  js: string;
  imports: readonly Import[];
  files: Files;
  /** Without it there is no input and no argument. */
  given?: Given;
}

/** What a program is given: its file's name, the lines of the input, and its arguments. */
export interface Given {
  name: string;
  lines: string[];
  argv: readonly string[];
  /** Hears of a `prompt` that has no line left. */
  atEnd?(): void;
}

/**
 * What a program of a course asks its reader with, in a browser and in Node.js: `prompt` answers the
 * next line of the input and null after the last, and `process` has the arguments and nothing else.
 */
function globalsOf({ name, lines, argv, atEnd }: Given, out: Out) {
  const say = (message: unknown) => {
    if (message !== undefined) out.print("stdout", `${message}\n`);
  };
  return {
    prompt: (message?: unknown, usual?: unknown) => {
      say(message);
      if (lines.length === 0) atEnd?.();
      const line = lines.shift() ?? null;
      return line === "" && usual !== undefined ? `${usual}` : line;
    },
    alert: say,
    process: { argv: ["node", name, ...argv], env: {} },
  };
}

/** Puts `values` on the global scope; answers the function that takes them back. */
function lend(values: object): () => void {
  const before = Object.keys(values).map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  for (const [name, value] of Object.entries(values))
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  return () => {
    for (const [name, own] of before) {
      Reflect.deleteProperty(globalThis, name);
      if (own) Object.defineProperty(globalThis, name, own);
    }
  };
}

/** A program in the scope of its run, which has not begun. */
export interface Running {
  /** The module's URL, which the stacks of its errors name. */
  url: string;
  /** Runs the module; rejects with what it throws. */
  load(): Promise<unknown>;
  /** What nothing caught so far. */
  failures: Failure[];
  /** Waits in the browser's own time, which the program's clocks do not know. */
  tick(ms: number): Promise<void>;
  /** The timeouts that are to come and the workers that live. */
  pending(): { timeouts: number; workers: number };
}

/**
 * Gives a program its console, timers, workers, input and arguments, and `act` the program; then takes
 * them back. The answer is what nothing caught. `prelude` is the text of ./worker-prelude.ts, which the program's
 * workers run first; without it the program has no `Worker`. It imports what the site added.
 */
export async function perform(
  { js, imports, files, given = { name: "main", lines: [], argv: [] } }: Program,
  out: Out,
  prelude: string | undefined,
  site: SiteModules,
  act: (running: Running) => Promise<void>,
): Promise<Failure[]> {
  const scope = globalThis as unknown as EventTarget & Record<string, unknown>;
  const failures: Failure[] = [];
  const onError = (event: Event) => {
    event.preventDefault();
    const { error, message } = event as ErrorEvent;
    failures.push(error != null ? { error } : { message: String(message) });
  };
  const onRejection = (event: Event) => {
    event.preventDefault();
    failures.push({ error: (event as PromiseRejectionEvent).reason });
  };
  const before = new Set(Object.getOwnPropertyNames(globalThis));
  // The program before may have set another.
  Reflect.set(Error, "stackTraceLimit", CALLS);
  const restoreConsole = captureConsole(out);
  const timers = trackTimers();
  const workers = trackWorkers(prelude, out);
  const takeBack = lend(globalsOf(given, out));
  scope.addEventListener("error", onError);
  scope.addEventListener("unhandledrejection", onRejection);
  const { real } = timers;
  const space = moduleSpace();
  try {
    const url = space.add("main", link(js, imports, site, space, files));
    files.urls.set(files.main, url);
    await act({
      url,
      load: () => loadUrl(space, url),
      failures,
      tick: (ms) => new Promise<void>((resolve) => real.setTimeout(resolve, ms)),
      pending: () => ({ timeouts: timers.pending(), workers: workers.live() }),
    });
  } catch (error) {
    failures.unshift({ error });
  } finally {
    for (const failure of failures) if ("error" in failure) named(failure.error, space);
    space.close();
    workers.stop();
    timers.stop();
    scope.removeEventListener("error", onError);
    scope.removeEventListener("unhandledrejection", onRejection);
    restoreConsole();
    takeBack();
    for (const name of Object.getOwnPropertyNames(globalThis))
      if (!before.has(name)) Reflect.deleteProperty(globalThis, name);
  }
  return failures;
}

const answer = (status: "ok" | "error", data: Diagnostic[]) => ({
  status,
  items: data.length === 0 ? [] : [{ kind: "application/vnd.playground.diagnostics+json", data }],
});

/** The `run` output: runs the document, unless it has a syntax error. */
export async function run(
  context: ProduceContext,
  language: Language,
  prelude: string | undefined,
  site: SiteModules,
) {
  const { document, print, emit, signal, stdin = "", argv = [] } = context;
  const { js, map, diagnostics } = language.transpile(document.text);
  if (diagnostics.some(isError)) return answer("error", diagnostics);
  const imports = language.importsOf(js);
  const files = filesOf(document, { js, imports }, language);
  if (files.wrong.length > 0) return answer("error", files.wrong);
  const out: Out = {
    print,
    table: (data) => emit([{ kind: "application/vnd.playground.table+json", data }]),
  };
  let url = "";
  const given = {
    name: `main${language.extension}`,
    lines: stdin === "" ? [] : stdin.replace(/\r?\n$/, "").split(/\r?\n/),
    argv,
    atEnd: withoutInput(context),
  };
  const failures = await perform(
    { js, imports, files, given },
    out,
    prelude,
    site,
    async (running) => {
      const { load, failures, tick, pending } = running;
      url = running.url;
      await load();
      // Promise jobs, timeouts and workers the module left behind.
      const deadline = performance.now() + SETTLE_MS;
      await tick(0);
      const left = () => pending().timeouts + pending().workers;
      while (left() > 0 && performance.now() < deadline && !signal.aborted && failures.length === 0)
        await tick(5);
      await tick(0);
      const { workers } = pending();
      if (workers > 0 && !signal.aborted && failures.length === 0)
        print(
          "stderr",
          `The run ended ${workers === 1 ? "a worker" : `${workers} workers`} still running after ${SETTLE_MS / 1000} s: end each with terminate() or close().\n`,
        );
    },
  );

  const source = new Source(document, language, map, files.ran);
  /** What the program and its files import that is not there. */
  const all = [...files.modules].map(([name, module]) => ({ name, imports: module.imports }));
  const strangers = [{ name: files.main, imports }, ...all].flatMap(({ name: from, imports }) =>
    imports
      .map(({ specifier }) => ({ specifier, from }))
      .filter(
        ({ specifier: s }) => !Object.hasOwn(site.entries, s) && files.find(from, s) === undefined,
      ),
  );
  const marks = failures.flatMap((failure) => {
    if (!("error" in failure)) {
      print("stderr", `Uncaught ${failure.message.replace(/^Uncaught /, "")}\n`);
      return [];
    }
    const { error } = failure;
    print("stderr", `Uncaught ${tried(() => source.report(error, url))}\n`);
    const message = tried(() => inspect(error));
    // The engine names a module it did not find; the reader also gets what there is.
    const absent = strangers.find(({ specifier }) => message.includes(specifier));
    if (absent !== undefined) {
      const { specifier, from } = absent;
      const why = nothingAt(specifier, site.available, document.files, language.extension, from);
      print("stderr", `${why}\n`);
    }
    // Its class and message: the page shows a message that the text above it has as a link to the line alone.
    const headline = tried(() => (error instanceof Error ? errorText(error) : inspect(error)));
    return source.markCall(source.calls(error, url), headline) ?? [];
  });
  return answer(failures.length === 0 ? "ok" : "error", marks);
}
