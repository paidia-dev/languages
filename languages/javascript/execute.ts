/**
 * Runs a JavaScript program, an ES module in text, in the run worker of the JavaScript and
 * TypeScript packages, by importing it from a blob: URL (policy `wasm`, not `eval`).
 *
 * - **Output.** What the program prints through `console` (./console.ts) is streamed as
 *   `text/x-ansi`, stdout and stderr apart.
 * - **The end of a run.** The run ends when the module has run (top-level `await` included),
 *   the timeouts it set have fired and the workers it started have ended, and at the latest
 *   `SETTLE_MS` after the module ran; intervals are then cleared and workers ended.
 * - **Failures.** An exception that nothing caught (in the program or in one of its workers),
 *   an unhandled rejection and a failed import end it with an `Uncaught …` line on stderr and
 *   status `error`.
 * - **Workers.** `new Worker(url)` starts a classic worker from a blob: URL the program made
 *   (the frame's policy allows no other, and Chromium starts no module worker from one in the
 *   frame's opaque origin). Its script is the blob's after ./worker-prelude.ts, as one blob, so
 *   its console prints to the run's output and its `location` is that blob's URL. It ends with
 *   `terminate()` or `close()`, or with the run. A worker has the frame's policy: no network.
 *   The workers a worker starts are the browser's own, ended with it. A program that reaches
 *   the browser's own `Worker` (`Object.getPrototypeOf(Worker)`) starts one the run does not
 *   track, which lives as long as the run worker: no more than the frame allowed before.
 * - **Isolation.** Every run imports afresh and removes the globals the program added, so runs
 *   affect each other as little as possible in a worker that lives on. A program that never
 *   ends is the host's timeout, which restarts the worker (the framework's
 *   docs/protocol.md §4.4).
 */
import type { Item } from "@paidia/protocol";
import { captureConsole, isEnvelope, type Print, type Stream } from "./console.ts";
import { inspect } from "./inspect.ts";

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
 * answers how many are live and the function that ends them. Without a `Worker` (the
 * conformance kit's Node world) the program has none.
 */
function trackWorkers(prelude: string | undefined, print: Print) {
  const scope = globalThis as unknown as { Worker?: typeof Worker; URL: typeof URL };
  const Native = scope.Worker;
  if (Native === undefined || prelude === undefined) return { live: () => 0, stop: () => {} };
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
        else print(message.stream, message.text);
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

let node: ReturnType<typeof findNode> | null | undefined;

/**
 * Under the conformance kit's Node world (the framework's docs/protocol.md §3.1), never in a
 * browser: Node cannot import a blob: URL, nor `import()` from this script,
 * so a module goes through a file and the main context's loader. The loader
 * is experimental, and Node says so once, which must not reach a program's
 * output: `warmUp` makes that happen at start.
 */
function nodeWorld() {
  if (node === undefined) node = findNode();
  return node;
}

function findNode() {
  const getBuiltinModule = (
    globalThis as { playground?: { node?: { getBuiltinModule: typeof process.getBuiltinModule } } }
  ).playground?.node?.getBuiltinModule;
  const fs = getBuiltinModule?.("node:fs");
  const vm = getBuiltinModule?.("node:vm");
  if (!fs || !vm) return null;
  const load = vm.runInThisContext("(url) => import(url)", {
    importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
  }) as (url: string) => Promise<unknown>;
  return { fs, load, tmpdir: getBuiltinModule?.("node:os")?.tmpdir() ?? "/tmp" };
}

/** Lets Node's note about its loader pass before the first run (it comes at the first import, on a later tick). */
export async function warmUp(): Promise<void> {
  await nodeWorld()?.load("data:text/javascript,");
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** `import(url)` of a module in text: from a blob: URL, or in Node.js (the conformance kit) from a file. */
async function importModule(source: string): Promise<void> {
  const node = nodeWorld();
  if (node) {
    const { fs, load } = node;
    const dir = fs.mkdtempSync(`${node.tmpdir}/playground-js-`);
    try {
      fs.writeFileSync(`${dir}/main.mjs`, source);
      await load(`file://${dir}/main.mjs`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    return;
  }
  const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
  try {
    await import(/* @vite-ignore */ url);
  } catch (error) {
    // The engine's message names the blob: URL, which says nothing to the reader.
    if (error instanceof Error) error.message = error.message.split(url).join("main");
    throw error;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The line a failure prints: an error event of a worker carries its message alone. */
function uncaught(failure: { error: unknown } | { message: string }): string {
  if ("error" in failure) return `Uncaught ${inspect(failure.error)}\n`;
  return `Uncaught ${failure.message.replace(/^Uncaught /, "")}\n`;
}

/**
 * Runs the module in `js`, printing through `print`; whether it ended without an uncaught
 * failure. `prelude` is the text of ./worker-prelude.ts, which the program's workers run first;
 * without it the program has no `Worker`.
 */
export async function execute(
  js: string,
  print: Print,
  signal: AbortSignal,
  prelude?: string,
): Promise<boolean> {
  const scope = globalThis as unknown as EventTarget & Record<string, unknown>;
  const failures: ({ error: unknown } | { message: string })[] = [];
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
  const restoreConsole = captureConsole(print);
  const timers = trackTimers();
  const workers = trackWorkers(prelude, print);
  scope.addEventListener("error", onError);
  scope.addEventListener("unhandledrejection", onRejection);
  const { real } = timers;
  const tick = (ms: number) => new Promise<void>((resolve) => real.setTimeout(resolve, ms));
  try {
    await importModule(js);
    // Promise jobs, timeouts and workers the module left behind.
    const deadline = performance.now() + SETTLE_MS;
    await tick(0);
    while (
      timers.pending() + workers.live() > 0 &&
      performance.now() < deadline &&
      !signal.aborted &&
      failures.length === 0
    )
      await tick(5);
    await tick(0);
    const left = workers.live();
    if (left > 0 && !signal.aborted && failures.length === 0)
      print(
        "stderr",
        `The run ended ${left === 1 ? "a worker" : `${left} workers`} still running after ${SETTLE_MS / 1000} s: end each with terminate() or close().\n`,
      );
  } catch (error) {
    failures.unshift({ error });
  } finally {
    workers.stop();
    timers.stop();
    scope.removeEventListener("error", onError);
    scope.removeEventListener("unhandledrejection", onRejection);
    restoreConsole();
    for (const name of Object.getOwnPropertyNames(globalThis))
      if (!before.has(name)) Reflect.deleteProperty(globalThis, name);
  }
  for (const failure of failures) print("stderr", uncaught(failure));
  return failures.length === 0;
}

/**
 * A `Print` that streams to `emit` as `text/x-ansi` items: text of one stream is gathered for
 * up to 40 ms. Call `flush` when the run ends.
 */
export function streamer(emit: (items: Item[]) => void) {
  let pending: { stream: Stream; text: string } | undefined;
  let flushed = performance.now();
  const flush = () => {
    if (pending === undefined) return;
    const item: Item = { kind: "text/x-ansi", data: pending };
    pending = undefined;
    flushed = performance.now();
    emit([item]);
  };
  const print: Print = (stream, text) => {
    if (pending !== undefined && pending.stream !== stream) flush();
    pending = { stream, text: (pending?.text ?? "") + text };
    if (performance.now() - flushed > 40) flush();
  };
  return { print, flush };
}
