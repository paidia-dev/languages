/**
 * The run worker of the JavaScript and TypeScript packages: serves the `run`
 * output, and for TypeScript the `js` output (the transpiled program).
 * TypeScript's `transpileModule` (typescript.js, loaded as a script) turns
 * the document into an ES module, which the worker runs by importing it from
 * a blob: URL, so the package needs policy `wasm`, not `eval`.
 *
 * What the program prints through `console` is streamed as `text/x-ansi`:
 * `log`, `info` and `debug` to stdout, `warn`, `error` and `trace` to stderr.
 * The run ends when the module has run (top-level `await` included) and the
 * timeouts it set have fired; intervals are then cleared. An exception that
 * nothing caught, an unhandled rejection and a failed import end it with an
 * `Uncaught …` line on stderr and status `error`. A program that has a syntax
 * error does not run: the status is `error` with its diagnostics.
 *
 * Every run imports afresh and removes the globals the program added, so runs
 * affect each other as little as possible in a worker that lives on. A
 * program that never ends is the host's timeout, which restarts the worker
 * (the framework's docs/protocol.md §4.4).
 */
import type * as TS from "typescript";
import type { Item, OutputDecl } from "@code-playgrounds/protocol";
import { type Diagnostic, serve } from "@code-playgrounds/worker";
import { format, inspect } from "./inspect.ts";
import { lineStarts, positionAt } from "./positions.ts";

importScripts("typescript.js");
const ts = (globalThis as unknown as { ts: typeof TS }).ts;

interface Config {
  language: "javascript" | "typescript";
  outputs: OutputDecl[];
}

type Stream = "stdout" | "stderr";
type Print = (stream: Stream, text: string) => void;

/** How long the run waits for timeouts the program set once its module has run. */
const SETTLE_MS = 15_000;

function transpile(code: string, language: Config["language"]) {
  const out = ts.transpileModule(code, {
    fileName: language === "typescript" ? "main.ts" : "main.js",
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2023,
      module: ts.ModuleKind.ESNext,
      allowJs: true,
      sourceMap: false,
    },
  });
  const starts = lineStarts(code);
  const diagnostics: Diagnostic[] = (out.diagnostics ?? [])
    .filter((d) => d.start !== undefined)
    .map((d) => ({
      range: {
        start: positionAt(starts, d.start ?? 0),
        end: positionAt(starts, (d.start ?? 0) + (d.length ?? 0)),
      },
      severity: d.category === ts.DiagnosticCategory.Error ? 1 : 2,
      source: "ts",
      code: d.code,
      message: ts.flattenDiagnosticMessageText(d.messageText, "\n"),
    }));
  return { js: out.outputText, diagnostics };
}

/** Diagnostics of the text `skip` lines into `code`, as the document's own. */
const shifted = (diagnostics: Diagnostic[], skip: number): Diagnostic[] =>
  diagnostics.map((d) => ({
    ...d,
    range: {
      start: { ...d.range.start, line: Math.max(0, d.range.start.line - skip) },
      end: { ...d.range.end, line: Math.max(0, d.range.end.line - skip) },
    },
  }));

type Scope = typeof globalThis & Record<string, unknown>;

/** Replaces the console's methods; answers what puts them back. */
function captureConsole(print: Print): () => void {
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

let node: ReturnType<typeof findNode> | null | undefined;

/**
 * Under the conformance kit's Node world (the framework's docs/protocol.md §3.1), never in a
 * browser: Node cannot import a blob: URL, nor `import()` from this script,
 * so a module goes through a file and the main context's loader. The loader
 * is experimental, and Node says so once, which must not reach a program's
 * output: it is made at start (the first call).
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

/** Runs the module in `js`, printing through `print`; whether it ended without an uncaught failure. */
async function execute(js: string, print: Print, signal: AbortSignal): Promise<boolean> {
  const scope = globalThis as unknown as EventTarget & Record<string, unknown>;
  const failures: unknown[] = [];
  const onError = (event: Event) => {
    event.preventDefault();
    failures.push((event as ErrorEvent).error ?? (event as ErrorEvent).message);
  };
  const onRejection = (event: Event) => {
    event.preventDefault();
    failures.push((event as PromiseRejectionEvent).reason);
  };
  const before = new Set(Object.getOwnPropertyNames(globalThis));
  const restoreConsole = captureConsole(print);
  const timers = trackTimers();
  scope.addEventListener("error", onError);
  scope.addEventListener("unhandledrejection", onRejection);
  const { real } = timers;
  const tick = (ms: number) => new Promise<void>((resolve) => real.setTimeout(resolve, ms));
  try {
    await importModule(js);
    // Promise jobs and timeouts the module left behind.
    const deadline = performance.now() + SETTLE_MS;
    await tick(0);
    while (
      timers.pending() > 0 &&
      performance.now() < deadline &&
      !signal.aborted &&
      failures.length === 0
    )
      await tick(5);
    await tick(0);
  } catch (error) {
    failures.unshift(error);
  } finally {
    timers.stop();
    scope.removeEventListener("error", onError);
    scope.removeEventListener("unhandledrejection", onRejection);
    restoreConsole();
    for (const name of Object.getOwnPropertyNames(globalThis))
      if (!before.has(name)) Reflect.deleteProperty(globalThis, name);
  }
  for (const failure of failures) print("stderr", `Uncaught ${inspect(failure)}\n`);
  return failures.length === 0;
}

async function start(config: Config) {
  const { language } = config;
  // Node's note about its loader comes at the first import, and on a later tick.
  await nodeWorld()?.load("data:text/javascript,");
  await new Promise((resolve) => setTimeout(resolve, 0));
  serve({
    name: "typescript",
    version: ts.version,
    outputs: config.outputs,
    produce: {
      run: async ({ document, context, emit, signal }) => {
        // Hidden and visible context files come first, as one source: the
        // document's own lines are `skip` lines further down.
        const before = context.filter((c) => c.role === "prelude" || c.role === "setup");
        const prefix = before.map((c) => `${c.text}\n`).join("");
        const skip = prefix === "" ? 0 : prefix.split("\n").length - 1;
        const { js, diagnostics } = transpile(prefix + document.text, language);
        if (diagnostics.some((d) => d.severity === 1))
          return {
            status: "error",
            items: [
              {
                kind: "application/vnd.playground.diagnostics+json",
                data: shifted(diagnostics, skip),
              },
            ],
          };

        let pending: { stream: Stream; text: string } | undefined;
        let flushed = performance.now();
        const flush = () => {
          if (pending === undefined) return;
          const item: Item = { kind: "text/x-ansi", data: pending };
          pending = undefined;
          flushed = performance.now();
          emit([item]);
        };
        const ok = await execute(
          js,
          (stream, text) => {
            if (pending !== undefined && pending.stream !== stream) flush();
            pending = { stream, text: (pending?.text ?? "") + text };
            if (performance.now() - flushed > 40) flush();
          },
          signal,
        );
        flush();
        return ok ? "ok" : "error";
      },
      js: ({ document }) => {
        const { js, diagnostics } = transpile(document.text, language);
        if (diagnostics.some((d) => d.severity === 1))
          return {
            status: "error",
            items: [{ kind: "application/vnd.playground.diagnostics+json", data: diagnostics }],
          };
        return {
          status: "ok",
          items: [
            {
              kind: "application/vnd.playground.code+json",
              data: { language: "javascript", text: js },
            },
          ],
        };
      },
    },
  });
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;
world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<Config>)
    .then(start),
);
