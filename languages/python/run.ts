/**
 * The run worker of the Python package: serves the `run` output with Pyodide,
 * CPython 3.14 built to WebAssembly (pyodide.mjs and its files, loaded from
 * the package alone: `fetch` and `import()` of `self.playground.url(…)`).
 * Pyodide's loader is an ES module, which a classic worker imports
 * dynamically; the worker itself stays classic (Chromium starts no module
 * worker from the frame's blob: URL).
 *
 * Packages are Pyodide's own wheels in `packages/`, listed in the package's
 * `pyodide-lock.json` (modules/languages/_python/package.nix): the site's choice, and `tzdata`,
 * the time zones, which a program gets that imports `zoneinfo`. Python's `turtle` is there too, on a
 * canvas of this package (`./turtle_svg.py`). Before a run, Pyodide's
 * `loadPackagesFromImports` installs those the program imports, from these
 * files: there is no package index and no network. A figure matplotlib shows
 * is an `image/svg+xml` item (`./backend.py`), and so is a turtle's drawing. A package with ManimGX shows
 * scenes too (languages/python-manim).
 *
 * The files beside the code are in the program's directory, which is on `sys.path`: `import greet`
 * runs `greet.py`, and what these files import is installed too.
 *
 * `./runner.py` executes the program, in an environment of its own or in that of
 * its session (docs/plan.md L66), and streams what it writes; this file turns that
 * into `text/x-ansi` items and a status. An exception ends the run with its
 * traceback on stderr, status `error` and a diagnostics item at its line.
 *
 * The reader's input text is `sys.stdin` and their arguments follow `main.py` in
 * `sys.argv`. A program without input text asks the reader for each line, in the
 * variant that can suspend it (JSPI, Pyodide's `run_sync`); in the other it is at
 * the end of its input (L73).
 *
 * Stop ends a program where it waits (`await`, `input()`, `time.sleep` where a program can be
 * suspended), and what it left in its session stays. Nothing can interrupt Python while it computes (`KeyboardInterrupt` needs a
 * SharedArrayBuffer, which the sandbox lacks): the host then restarts the worker, as
 * after its time limit (the framework's docs/protocol.md §4.4), and the sessions are gone.
 *
 * Several programs may be under way: while one waits, another computes, in an
 * environment of its own; how is in `./runner.py`. Only the runs of one session go one after the other (`inTurn`).
 *
 * `check` runs the page's tests after the program (`./checks.py`, docs/plan.md L67). What they and the
 * program print is not shown.
 *
 * `steps` runs the program again, on what the reader typed for the last run, and shows what is in its
 * variables after each statement (`./steps.py`).
 *
 * `bytecode` and `tree` show the program without running it (`./listings.py`).
 */
import type { Item } from "@paidia/protocol";
import { type ProduceContext, serve, type Server } from "@paidia/worker";
import { others } from "../beside.ts";
import { Checks, skipped } from "../checks.ts";
import { endedWith, ending } from "../ended.ts";
import { Frames } from "../frames.ts";
import { LastRuns, type Read } from "../last-run.ts";
import { printed } from "../show.ts";
import type { Place } from "../trace.ts";
import BACKEND from "./backend.py?raw";
import CHECKS from "./checks.py?raw";
import LISTINGS from "./listings.py?raw";
import RUNNER from "./runner.py?raw";
import { added, thereIs } from "./site.ts";
import STEPS from "./steps.py?raw";

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

type Stream = "stdout" | "stderr";

/** Takes what a program shows: an `item` is whole, as JSON, and a `step` is the name of what begins (`ProduceContext.step`). */
type Emit = (kind: Stream | "image" | "html" | "item" | "step", data: string) => void;

interface Writer {
  write(bytes: Uint8Array): number;
}

interface Pyodide {
  runPython(code: string, options?: { globals?: unknown }): unknown;
  loadPackagesFromImports(
    code: string,
    options: {
      messageCallback: (message: string) => void;
      errorCallback: (message: string) => void;
    },
  ): Promise<unknown>;
  setStdout(writer: Writer): void;
  setStderr(writer: Writer): void;
  /** Pyodide's own: `on_fatal` hears of an error after which this Python cannot go on. */
  _api: { on_fatal?: (error: unknown) => void };
  globals: { get(name: string): unknown; set(name: string, value: unknown): void };
  version: string;
}

/** A program's task, as Pyodide hands it out: to await it destroys it, but not a copy. */
interface Task extends Promise<unknown> {
  copy(): Task;
  destroy(): void;
}

/** How checks.py tells of a test: that it begins, then how it ended, with a comparison's two values. */
type Reported = (
  name: string,
  ok?: boolean,
  message?: string,
  expected?: string | null,
  got?: string | null,
  skipped?: string,
) => void;

/** What `./steps.py` is told of the program's text, from 1, and tells of its run. */
interface Page {
  first: number;
  last: number;
  places(statements: string): void;
  tell(moment: string): boolean;
  end(): void;
}

/** A statement as `./steps.py` has it: its title, where it begins and ends, and whether it is quiet. */
type Statement = [string, number, number, number, number, boolean] | null;

const placeOf = ([title, line, character, last, end, isQuiet]: NonNullable<Statement>): Place => ({
  title,
  range: { start: { line, character }, end: { line: last, character: end } },
  isQuiet,
});

type LoadPyodide = (options: Record<string, unknown>) => Promise<Pyodide>;

/**
 * The `indexURL` Pyodide builds the addresses of its files from. A worker
 * made from a blob: URL has no directory to resolve a relative `indexURL`
 * against, and the world's `fetch` serves a package path, not a URL, so
 * `serveIndex` maps this address, which is never requested, to the path.
 */
const INDEX = "https://pyodide.invalid/";

/** Makes `fetch` answer the addresses under `INDEX` with the package's files. */
function serveIndex() {
  const packageFetch = globalThis.fetch;
  globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    return packageFetch(url.startsWith(INDEX) ? url.slice(INDEX.length) : input, init);
  };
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
    return (await import(/* @vite-ignore */ self.playground.url("pyodide.mjs"))) as {
      loadPyodide: LoadPyodide;
    };
  } finally {
    scope.importScripts = importScripts;
  }
}

/** The answer of `run` in ./runner.py, or none of a program that ended without a failure. */
interface Answer {
  diagnostics: unknown[];
  /** The exit status of a program that ended itself with one, and did not say why. */
  exit?: number;
  /** Of a check: whether every test ran. */
  ended?: boolean;
}

type Ended = "ok" | { status: "ok" | "error"; items: Item[] };

/** The status of an answer, and items for the lines the program failed at and for its exit status. */
function produced(answer: unknown): Ended {
  if (answer === null || answer === undefined) return "ok";
  const { diagnostics, ended, exit } = JSON.parse(String(answer)) as Answer;
  const items: Item[] = [];
  if (exit !== undefined) items.push(ending(`${endedWith(exit)}\n`));
  if (diagnostics.length > 0) items.push({ kind: DIAGNOSTICS, data: diagnostics });
  return { status: ended ? "ok" : "error", items };
}

async function start(): Promise<Server> {
  // The files are the package's own: Pyodide fetches them through the
  // world's `fetch`, by path.
  const { loadPyodide } = await loadLoader();
  const { default: createPyodideModule } = (await import(
    /* @vite-ignore */ self.playground.url("pyodide.asm.mjs")
  )) as {
    default: unknown;
  };

  const lock = await fetch("pyodide-lock.json").then((r) => r.text());
  const libraries = await added();
  // What is written to the descriptors 1 and 2, by `print`, `os.write(1, …)` or C, is the program's
  // that computes.
  let emit: Emit | undefined;
  // A character may come in parts, with another program's between them: each has its decoders.
  const decoders = new WeakMap<Emit, Record<Stream, TextDecoder>>();
  const writer = (stream: Stream) => ({
    write: (bytes: Uint8Array) => {
      if (emit) {
        const mine = decoders.get(emit) ?? { stdout: new TextDecoder(), stderr: new TextDecoder() };
        decoders.set(emit, mine);
        emit(stream, mine[stream].decode(bytes, { stream: true }));
      }
      return bytes.length;
    },
  });
  serveIndex();
  const pyodide = await loadPyodide({
    indexURL: INDEX,
    createPyodideModule,
    lockFileContents: lock,
    packageBaseUrl: `${INDEX}packages/`,
    stdout: () => {},
    stderr: () => {},
    args: ["-I", "-X", "utf8"],
  });
  pyodide._api.on_fatal = (error) => {
    // Chromium and WebKit throw a RangeError when the stack is full, Firefox an InternalError.
    if (!(error instanceof Error) || !/call stack|recursion/i.test(error.message)) return;
    // Pyodide throws it on, which ends the worker: a run that failed so says this.
    error.name = "RecursionError";
    error.message =
      "the program's calls or values are nested deeper than the browser allows, and Python started again";
    error.stack = String(error);
  };
  pyodide.runPython(RUNNER, { globals: pyodide.globals });
  pyodide.setStdout(writer("stdout"));
  pyodide.setStderr(writer("stderr"));
  const prepare = pyodide.globals.get("install") as (
    backend: string,
    turn: (now?: Emit) => void,
    there: string,
    libraries: string,
  ) => void;
  const turn = (now?: Emit) => {
    emit = now;
  };
  prepare(BACKEND, turn, thereIs(libraries), JSON.stringify(libraries.flatMap((l) => l.modules)));
  const run = pyodide.globals.get("run") as (
    source: string,
    emit: Emit,
    stdin: string,
    ask: (() => Promise<string | undefined>) | undefined,
    argv: string,
    files: string,
    session: string | undefined,
    tests?: string,
    report?: Reported,
    page?: Page,
  ) => Task;
  const stop = pyodide.globals.get("stop") as (task: Task) => void;
  const forget = pyodide.globals.get("forget") as (session?: string) => void;

  /**
   * Installs the packages that texts import, from the package's wheels, each text on its own (one
   * that does not parse hides no other's imports). Pyodide's own messages ("Loading numpy") stay
   * out of the output; its errors go to stderr.
   */
  const install = async (texts: string[], { print }: ProduceContext) => {
    for (const text of texts)
      await pyodide.loadPackagesFromImports(text, {
        messageCallback: () => {},
        errorCallback: (message) => print("stderr", `${message}\n`),
      });
  };

  /** Settles once no run of a session is under way or waits. */
  const sessions = new Map<string, Promise<unknown>>();

  /** Does the work of a run, once the runs before it in its session have ended. */
  const inTurn = async <T>({ session, signal, step }: ProduceContext, work: () => Promise<T>) => {
    if (session === undefined) return work();
    const before = sessions.get(session);
    const mine = (async () => {
      if (before) {
        // The host counts the time of each step: that of the wait is not the run's.
        const waits = setInterval(() => step("the run before it"), 1000);
        await Promise.race([
          before,
          new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true })),
        ]).finally(() => clearInterval(waits));
        signal.throwIfAborted();
        step("the program");
      }
      return work();
    })();
    const all = Promise.allSettled([before, mine]).then(() => {
      if (sessions.get(session) === all) sessions.delete(session);
    });
    sessions.set(session, all);
    return mine;
  };

  /** Runs `program` after the packages it imports are installed; Stop ends it where it waits. */
  const running = async (
    ctx: ProduceContext,
    texts: string[],
    program: () => Task,
  ): Promise<Ended> => {
    const { step, signal } = ctx;
    // The installation and the program each get the run's time limit (D57): the first
    // import of matplotlib takes seconds on a slow machine.
    step("installing the packages");
    await install(texts, ctx);
    if (signal.aborted) return "ok";
    step("the program");
    const task = program();
    const copy = task.copy();
    const stopped = () => stop(copy);
    signal.addEventListener("abort", stopped);
    try {
      return produced(await task);
    } finally {
      signal.removeEventListener("abort", stopped);
      copy.destroy();
    }
  };

  /** The files beside the code as the runner takes them, and those that are Python. */
  const besideOf = ({ files }: ProduceContext["document"]) => {
    const all = others(files, "main.py");
    return {
      files: JSON.stringify(all.map(({ name, text }) => [name, text])),
      modules: all.filter(({ name }) => name.endsWith(".py")).map(({ text }) => text),
    };
  };

  let listings: Pyodide["globals"] | undefined;
  /** An output that shows the program without running it (`./listings.py`), as an item of `kind`. */
  const shown =
    (name: "listing" | "tree", kind: string, more: object = {}) =>
    ({ document: { text, firstLine } }: ProduceContext) => {
      if (!listings) {
        listings = pyodide.runPython("globals().copy()", {
          globals: pyodide.globals,
        }) as Pyodide["globals"];
        pyodide.runPython(LISTINGS, { globals: listings });
      }
      const show = listings.get(name) as (source: string, before: number) => string;
      const data = JSON.parse(show(text, firstLine)) as Partial<Answer>;
      return data.diagnostics
        ? { status: "error" as const, items: [{ kind: DIAGNOSTICS, data: data.diagnostics }] }
        : { status: "ok" as const, items: [{ kind, data: { ...more, ...data } }] };
    };

  let knowsTests = false;
  let knowsSteps = false;
  const lastRuns = new LastRuns<never>();
  return {
    name: "pyodide",
    version: pyodide.version,
    sideBySide: ["run", "steps", "check", "bytecode", "tree"],
    produce: {
      run: (ctx) => {
        const { text: source } = ctx.document;
        const { files, modules } = besideOf(ctx.document);
        const program = (read: Read) =>
          run(
            source,
            // Once the run is stopped, `print` and `emit` drop what the program still shows.
            (stream, text) => {
              if (stream === "image") ctx.emit([{ kind: "image/svg+xml", data: text }]);
              else if (stream === "html") ctx.emit([{ kind: "text/html", data: text }]);
              else if (stream === "item") ctx.emit([JSON.parse(text) as Item]);
              else if (stream === "step") ctx.step(text);
              else ctx.print(stream, text);
            },
            ctx.stdin ?? "",
            // Python's `None` is JavaScript's `undefined`.
            ctx.host.features.includes("input")
              ? async () => (await read()) ?? undefined
              : undefined,
            JSON.stringify(ctx.argv ?? []),
            files,
            ctx.session,
          );
        return lastRuns.run(ctx, async (_, read) => ({
          answer: await inTurn(ctx, () => running(ctx, [source, ...modules], () => program(read))),
        }));
      },
      steps: (ctx) =>
        lastRuns.again(ctx, async ({ argv, input }) => {
          if (!knowsSteps) pyodide.runPython(STEPS, { globals: pyodide.globals });
          knowsSteps = true;
          const { text: source, firstLine, codeEnd } = ctx.document;
          const { files, modules } = besideOf(ctx.document);
          let statements: Statement[] = [];
          const steps = new Frames((line) => {
            const found = statements[line - firstLine - 1];
            return found ? placeOf(found) : undefined;
          });
          let said: string | undefined;
          const page: Page = {
            first: firstLine + 1,
            last: source.slice(0, codeEnd).split(/\r\n?|\n/).length,
            places: (text) => {
              statements = JSON.parse(text) as Statement[];
            },
            tell: (moment) => steps.tell(moment),
            end: () => {
              said = "";
            },
          };
          const emit: Emit = (stream, text) => {
            if (stream === "image") steps.show({ kind: "image/svg+xml", data: text });
            // HTML is what a cell of a notebook ends with, and this is none. The rest is for `run` alone.
            else if (stream !== "stdout" && stream !== "stderr") return;
            else if (said === undefined) steps.print(stream, text);
            else said += text;
          };
          const stdin = input.map((line) => `${line}\n`).join("");
          const answer = await running(ctx, [source, ...modules], () =>
            run(
              source,
              emit,
              stdin,
              undefined,
              JSON.stringify(argv),
              files,
              undefined,
              undefined,
              undefined,
              page,
            ),
          );
          const { status, items } =
            typeof answer === "string" ? { status: answer, items: [] } : answer;
          const end = said ? [printed(said), ...items] : items;
          return { status, items: steps.items(end, ctx.host.kinds) };
        }),
      check: async (ctx) => {
        const {
          tests,
          document: { text: source },
        } = ctx;
        if (tests === undefined) return "ok";
        if (!knowsTests) pyodide.runPython(CHECKS, { globals: pyodide.globals });
        knowsTests = true;
        const { files, modules } = besideOf(ctx.document);
        const checks = new Checks(ctx);
        const report: Reported = (name, ok, message, expected, got, reason) => {
          if (ok === undefined) checks.begin(name);
          else if (reason !== undefined) checks.add(skipped(name, reason));
          else
            checks.add({
              name,
              ok,
              ...(message ? { message } : {}),
              ...(typeof expected === "string" ? { expected, got: got ?? "" } : {}),
            });
        };
        const answer = await running(ctx, [source, ...modules, tests], () =>
          run(source, () => {}, "", undefined, "[]", files, undefined, tests, report),
        );
        checks.send();
        // Without an answer the check was stopped.
        if (typeof answer === "string" || answer.status === "error") return answer;
        return { ...answer, status: checks.close("tests.py") };
      },
      bytecode: shown("listing", "application/vnd.playground.code+json", { language: "text" }),
      tree: shown("tree", "application/vnd.playground.tree+json"),
    },
    reset: (session) => forget(session),
    release: (_refs, sessions) => {
      for (const session of sessions) forget(session);
    },
  };
}

serve(start());
