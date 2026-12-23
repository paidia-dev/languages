/**
 * The run worker of the Python package: serves the `run` output with Pyodide,
 * CPython 3.14 built to WebAssembly (pyodide.mjs and its files, loaded from
 * the package alone: `fetch` and `import()` of `self.playground.url(…)`).
 * Pyodide's loader is an ES module, which a classic worker imports
 * dynamically; the worker itself stays classic (Chromium starts no module
 * worker from the frame's blob: URL).
 *
 * Packages are the site's choice, made when the package is built
 * (modules/languages/python.nix): Pyodide's own wheels in `packages/`, listed in
 * the package's `pyodide-lock.json` and in `config.json`. Before a run, Pyodide's
 * `loadPackagesFromImports` installs those the program imports, from these
 * files: there is no package index and no network. A figure matplotlib shows
 * is an `image/svg+xml` item (`./backend.py`).
 *
 * `./runner.py` executes the program, in an environment of its own or in that of
 * its session (docs/plan.md L66), and streams what it
 * writes; this file turns that into `text/x-ansi` items and a status. An
 * exception ends the run with its traceback on stderr, status `error` and a
 * diagnostics item at its line. The reader's input text is `sys.stdin` and their
 * arguments follow `main.py` in `sys.argv`. Stop ends a program where it waits for an
 * `await`, and what it left in its session stays. Nothing can interrupt Python while it
 * computes (`KeyboardInterrupt` needs a SharedArrayBuffer, which the sandbox lacks): the host
 * then restarts the worker, as after its time limit (the framework's docs/protocol.md §4.4),
 * and the sessions are gone.
 *
 * `check` runs the page's tests after the program (`./checks.py`, docs/plan.md L67). What they and the
 * program print is not shown.
 */
import type { Item, OutputDecl } from "@paidia/protocol";
import { type ProduceContext, serve } from "@paidia/worker";
import { Checks, testsOf } from "../checks.ts";
import BACKEND from "./backend.py?raw";
import CHECKS from "./checks.py?raw";
import RUNNER from "./runner.py?raw";

interface Config {
  outputs: OutputDecl[];
  /** The packages of `packages/`, by their names in the lock file. */
  packages: string[];
}

type Stream = "stdout" | "stderr";

interface Pyodide {
  runPython(code: string, options?: { globals?: unknown }): unknown;
  loadPackagesFromImports(
    code: string,
    options: {
      messageCallback: (message: string) => void;
      errorCallback: (message: string) => void;
    },
  ): Promise<unknown>;
  globals: { get(name: string): unknown; set(name: string, value: unknown): void };
  version: string;
}

type LoadPyodide = (options: Record<string, unknown>) => Promise<Pyodide>;

const world = (
  globalThis as unknown as {
    playground: {
      url(path: string): string;
      starting(promise: PromiseLike<unknown>): void;
      node?: { getBuiltinModule(id: string): unknown };
    };
  }
).playground;

/**
 * `import()` of a package file. In a browser the platform's own; under the
 * conformance kit's Node world (the framework's docs/protocol.md §3.1) a script run by `vm`
 * has no dynamic import, so the main context's loader does it.
 */
function load(path: string): Promise<unknown> {
  const url = world.url(path);
  const vm = world.node?.getBuiltinModule("node:vm") as
    | {
        runInThisContext(code: string, options: unknown): (url: string) => Promise<unknown>;
        constants: { USE_MAIN_CONTEXT_DEFAULT_LOADER: symbol };
      }
    | undefined;
  if (!vm) return import(/* @vite-ignore */ url);
  // Node has no WorkerGlobalScope, by which Pyodide knows a worker.
  const scope = globalThis as unknown as Record<string, unknown>;
  scope["WorkerGlobalScope"] ??= { [Symbol.hasInstance]: () => true };
  return vm.runInThisContext("(url) => import(url)", {
    importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
  })(url);
}

/**
 * The `indexURL` Pyodide builds the addresses of its files from. A worker
 * made from a blob: URL has no directory to resolve a relative `indexURL`
 * against, and the world's `fetch` serves a package path, not a URL, so
 * `withIndex` maps this address, which is never requested, to the path.
 */
const INDEX = "https://pyodide.invalid/";

/** Runs `action` with `fetch` answering the files under `INDEX` from the package. */
async function withIndex<T>(action: () => Promise<T>): Promise<T> {
  const scope = globalThis as unknown as Record<string, unknown>;
  const packageFetch = globalThis.fetch;
  // A worker has a location, which Pyodide resolves a relative address against.
  scope["location"] ??= new URL(INDEX);
  globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    return packageFetch(url.startsWith(INDEX) ? url.slice(INDEX.length) : input, init);
  };
  try {
    return await action();
  } finally {
    globalThis.fetch = packageFetch;
  }
}

/**
 * Loads Pyodide's loader. At load it asks whether it runs in a classic worker,
 * which it refuses, by trying `importScripts` of a `data:` URL: the world
 * refuses that URL, and a browser would report a policy violation. It is
 * a classic worker that imports the loader dynamically, which works, so the
 * question gets the answer of a module worker.
 */
async function loadLoader(): Promise<{ loadPyodide: LoadPyodide }> {
  const scope = globalThis as unknown as { importScripts?: unknown };
  const importScripts = scope.importScripts;
  scope.importScripts = () => {
    throw new TypeError("importScripts is not available");
  };
  try {
    return (await load("pyodide.mjs")) as { loadPyodide: LoadPyodide };
  } finally {
    scope.importScripts = importScripts;
  }
}

/** The answer of `run` in ./runner.py, or none of a program that ended without a failure. */
interface Answer {
  diagnostics: unknown[];
  /** Of a check: whether every test ran. */
  ended?: boolean;
}

/** The status of an answer, and an item for the lines the program failed at. */
function produced(answer: unknown) {
  if (answer === null || answer === undefined) return "ok";
  const { diagnostics, ended } = JSON.parse(String(answer)) as Answer;
  const items: Item[] =
    diagnostics.length === 0
      ? []
      : [{ kind: "application/vnd.playground.diagnostics+json", data: diagnostics }];
  return { status: ended ? ("ok" as const) : ("error" as const), items };
}

async function start(config: Config) {
  // The files are the package's own: Pyodide fetches them through the
  // world's `fetch`, by path.
  const { loadPyodide } = await loadLoader();
  const { default: createPyodideModule } = (await load("pyodide.asm.mjs")) as {
    default: unknown;
  };

  const lock = await fetch("pyodide-lock.json").then((r) => r.text());
  let print: (stream: Stream, text: string) => unknown = () => {};
  // Output of the interpreter itself, not of `sys.stdout`.
  const pyodide = await withIndex(() =>
    loadPyodide({
      indexURL: INDEX,
      createPyodideModule,
      lockFileContents: lock,
      packageBaseUrl: `${INDEX}packages/`,
      stdout: (text: string) => print("stdout", `${text}\n`),
      stderr: (text: string) => print("stderr", `${text}\n`),
      args: ["-I", "-X", "utf8"],
    }),
  );
  pyodide.runPython(RUNNER, { globals: pyodide.globals });
  (pyodide.globals.get("install") as (backend: string) => void)(BACKEND);
  const run = pyodide.globals.get("run") as (
    parts: string,
    emit: unknown,
    stdin: string,
    argv: string,
    session: string | undefined,
    tests?: string,
    report?: (name: string, ok?: boolean, message?: string) => void,
  ) => Promise<unknown>;
  const stopRun = pyodide.globals.get("stop") as () => void;
  const stop = () => stopRun();
  const forget = pyodide.globals.get("forget") as (session?: string) => void;

  /**
   * Installs the packages the files import, from the package's wheels, each file on its own (one
   * that does not parse hides no other's imports). Pyodide's own messages ("Loading numpy") stay
   * out of the output; its errors go to stderr.
   */
  const install = async (parts: [string, string][]) => {
    for (const [, text] of parts)
      await withIndex(() =>
        pyodide.loadPackagesFromImports(text, {
          messageCallback: () => {},
          errorCallback: (message) => print("stderr", `${message}\n`),
        }),
      );
  };

  /**
   * The files of a program, by the names tracebacks give them: hidden and visible context files come
   * first, then the document, `main.py` whatever the page calls it.
   */
  const partsOf = ({ document, context }: ProduceContext): [string, string][] => [
    ...context
      .filter((c) => c.role === "prelude" || c.role === "setup")
      .map((c): [string, string] => [c.name, c.text]),
    ["main.py", document.text],
  ];

  /** Runs `program` after the packages it imports are installed; Stop ends it where it waits. */
  const running = async (
    { step, signal }: ProduceContext,
    texts: [string, string][],
    program: () => Promise<unknown>,
  ) => {
    try {
      // The installation and the program each get the run's time limit (D57): the first
      // import of matplotlib takes seconds on a slow machine.
      if (config.packages.length > 0) {
        step("installing the packages");
        await install(texts);
        if (signal.aborted) return "ok";
        step("the program");
      }
      signal.addEventListener("abort", stop);
      return produced(await program());
    } finally {
      signal.removeEventListener("abort", stop);
      print = () => {};
    }
  };

  let knowsTests = false;
  serve({
    name: "pyodide",
    version: pyodide.version,
    outputs: config.outputs,
    // They share the interpreter, and `print`.
    inTurn: ["run", "check"],
    produce: {
      run: (ctx) => {
        const parts = partsOf(ctx);
        // Once the run is stopped, `print` and `emit` say `false` and drop what the program still shows.
        print = ctx.print;
        return running(ctx, parts, () =>
          run(
            JSON.stringify(parts),
            (stream: Stream | "image" | "html", text: string) => {
              if (stream === "image") ctx.emit([{ kind: "image/svg+xml", data: text }]);
              else if (stream === "html") ctx.emit([{ kind: "text/html", data: text }]);
              else print(stream, text);
            },
            ctx.stdin ?? "",
            JSON.stringify(ctx.argv ?? []),
            ctx.session,
          ),
        );
      },
      check: async (ctx) => {
        const tests = testsOf(ctx.context);
        if (tests === undefined) return "ok";
        if (!knowsTests) pyodide.runPython(CHECKS, { globals: pyodide.globals });
        knowsTests = true;
        const parts = partsOf(ctx);
        const checks = new Checks(ctx);
        const report = (name: string, ok?: boolean, message?: string) => {
          if (ok === undefined) checks.begin(name);
          else checks.add({ name, ok, ...(message ? { message } : {}) });
        };
        const answer = await running(ctx, [...parts, ["tests.py", tests]], () =>
          run(JSON.stringify(parts), () => {}, "", "[]", undefined, tests, report),
        );
        checks.send();
        // Without an answer the check was stopped.
        if (typeof answer === "string" || answer.status === "error") return answer;
        return { ...answer, status: checks.close("tests.py") };
      },
    },
    reset: (session) => forget(session),
    release: (_refs, sessions) => {
      for (const session of sessions) forget(session);
    },
  });
}

world.starting(
  fetch("config.json")
    .then((r) => r.json() as Promise<Config>)
    .then(start),
);
