/**
 * The run worker of the Go package. Every output starts with Go's own compiler (./toolchain.ts):
 *
 * - `run` links the program and runs it in this worker (./process.ts): goroutines take turns on its
 *   one thread, and a sleep or a read lets the worker go on.
 *   - What it writes comes as it runs, as `text/x-ansi`, standard error apart: its first writes at
 *     once, so that they show even if it then computes for ever.
 *   - It reads the reader's input text, or, where the page gives none, asks for each line as it
 *     needs it (`playground/input`); its arguments are `os.Args[1:]`.
 *   - It has files of its own, in memory, in an empty directory, gone with the run, as is what it
 *     sets on the global scope through `syscall/js`.
 *   - An exit code other than 0 ends the output as `go run` does, with `exit status 1`; a panic and
 *     a deadlock with the runtime's own message and goroutine trace, and a diagnostic at the line.
 *     A program that waits for a connection or a signal from outside ends with a line that says so.
 * - `check` compiles and links the page's tests with the program, once, and runs them with Go's own
 *   `testing` (./check.ts). A panic ends the process, so the tests after it run in another.
 * - `assembly` is what the compiler generates for the reader's functions (`-S`, ./assembly.ts).
 * - `optimizer` is what it decided on the way: calls inlined, values moved to the heap (`-m`).
 *
 * Nothing can interrupt a program that computes and never waits: it is the host's timeout, which
 * restarts this worker (the framework's docs/protocol.md §4.4).
 */
import type { OutputDecl } from "@paidia/protocol";
import { type ProduceContext, serve } from "@paidia/worker";
import { Checks, testsOf } from "../checks.ts";
import { assembly } from "./assembly.ts";
import { declaredTests, REPORT, Report, TESTS, testMain } from "./check.ts";
import { Files, type Stdio } from "./files.ts";
import { GOROOT } from "./go-command.ts";
import {
  asleep,
  compiled,
  type Diagnostic,
  decisions,
  diagnostics,
  failure,
  lastWords,
  listed,
  type Source,
  said,
  seeksNetwork,
  stopped,
} from "./messages.ts";
import { type Ended, run, shareGlobals } from "./process.ts";
import { loadToolchain, type Toolchain } from "./toolchain.ts";

/** How many writes are sent at once; after them what a program writes is gathered for `FLUSH_MS`. */
const AT_ONCE = 50;
const FLUSH_MS = 40;
/** The longest text an item grows to, in characters. */
const LONGEST = 16 * 1024;
/** How much of standard error is kept to find where the program stopped, in characters. */
const KEPT = 64 * 1024;

/** Where `time.LoadLocation` finds the time zones. */
const ZONEINFO = `${GOROOT}/lib/time/zoneinfo.zip`;

const encoder = new TextEncoder();

/** The program's standard streams on the run's items. */
function streams({ emit, stdin, input }: ProduceContext) {
  const names = { 1: "stdout", 2: "stderr" } as const;
  const decoder = () => new TextDecoder("utf-8", { ignoreBOM: true });
  const decoders = { 1: decoder(), 2: decoder() };
  let pending: { stream: 1 | 2; text: string } | undefined;
  /** The last item sent, and how many were. */
  let last: { id: string; stream: 1 | 2; text: string } | undefined;
  let sent = 0;
  let flushed = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let errors = "";
  let network = false;

  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (pending === undefined) return;
    const { stream, text } = pending;
    pending = undefined;
    flushed = performance.now();
    sent++;
    // Text in a row is one item, sent again as it grows. Longer text has no id: the worker library
    // cuts it to fit messages.
    if (last?.stream === stream && last.text.length + text.length <= LONGEST) last.text += text;
    else last = { id: `text-${sent}`, stream, text };
    const item = { kind: "text/x-ansi", data: { stream: names[stream], text: last.text } };
    emit([last.text.length > LONGEST ? item : { ...item, id: last.id, op: "replace" }]);
  };
  const show = (stream: 1 | 2, text: string) => {
    if (text === "") return;
    if (stream === 2) errors = (errors + text).slice(-KEPT);
    network ||= seeksNetwork(text);
    if (pending !== undefined && pending.stream !== stream) flush();
    pending = { stream, text: (pending?.text ?? "") + text };
    if (sent < AT_ONCE || performance.now() - flushed > FLUSH_MS) flush();
    // A program that waits writes nothing more: the rest goes when the worker is next free.
    else timer ??= setTimeout(flush, FLUSH_MS);
  };

  // The input text whole, or the reader line by line.
  let rest: Uint8Array | undefined = stdin ? encoder.encode(stdin) : undefined;
  const asks = rest === undefined;
  const stdio: Stdio = {
    write: (stream, bytes) => show(stream, decoders[stream].decode(bytes, { stream: true })),
    read: async (max) => {
      if (asks && (rest === undefined || rest.length === 0)) {
        flush();
        const line = await input();
        rest = line === null ? new Uint8Array(0) : encoder.encode(`${line}\n`);
      }
      const bytes = (rest ?? new Uint8Array(0)).subarray(0, max);
      rest = rest?.subarray(bytes.length);
      return bytes;
    },
  };
  /** Ends the program's own text: the bytes of a character it did not finish, and a hint. */
  const end = () => {
    show(1, decoders[1].decode());
    show(2, decoders[2].decode());
    if (network) show(2, "A program here has no network: it reaches only its own servers.\n");
  };
  return { stdio, show, end, flush, errors: () => errors };
}

function start(toolchain: Toolchain, outputs: OutputDecl[]) {
  const compile = async ({ document, firstLine, signal }: ProduceContext, flags: string[]) => {
    const source = { text: document.text, firstLine, there: toolchain.there };
    return { source, result: await toolchain.compile(compiled(source), flags, signal) };
  };
  const failed = (output: string, source: Source) => ({
    status: "error" as const,
    items: [listed(failure(output, source))],
  });

  /** What a program finds: its directories, the time zones, and the names of this computer. */
  const system = () => {
    const files = new Files();
    files.makeDirectory("/tmp");
    files.makeDirectory("/home");
    files.write(ZONEINFO, toolchain.zones);
    files.write("/etc/hosts", "127.0.0.1 localhost\n");
    return files;
  };
  const environment = {
    env: { HOME: "/home", TMPDIR: "/tmp", ZONEINFO },
    cwd: "/home",
  };

  serve({
    name: "go",
    version: toolchain.version,
    outputs,
    features: ["input"],
    produce: {
      run: async (context) => {
        const { argv = [], signal } = context;
        const { source, result } = await compile(context, []);
        if (!result.ok) return failed(result.output, source);
        const linked = await toolchain.link(result, signal);
        if (!linked.ok) return failed(linked.output, source);

        const { stdio, show, end, flush, errors } = streams(context);
        // Through `syscall/js` a program can wait for the browser's own events, and set globals.
        const js = result.imports.has("syscall/js");
        const restore = js ? shareGlobals() : undefined;
        let code: number;
        try {
          const ended = await run({
            module: linked.program,
            argv: ["main", ...argv],
            ...environment,
            files: system(),
            stdio,
            alone: !js,
            signal,
          });
          code = ended.code;
          end();
          if (ended.asleep !== undefined) {
            const { deadlock, text } = asleep(ended.asleep);
            show(2, text);
            if (!deadlock) code = 0;
          }
          if (code !== 0) show(2, `exit status ${code}\n`);
        } finally {
          restore?.();
          flush();
        }
        if (code === 0) return "ok";
        const place = stopped(errors(), source);
        return { status: "error", items: place ? [listed([place])] : [] };
      },

      check: async (context) => {
        const { document, firstLine, signal } = context;
        const given = testsOf(context.context);
        if (given === undefined) return "ok";
        const checks = new Checks(context);
        /** The tests are at fault, not the reader's code. */
        const wrong = (message: string) => {
          checks.add({ name: TESTS, ok: false, message });
          return "error" as const;
        };
        const tests = declaredTests(given);
        const refused = tests.find(({ problem }) => problem !== undefined);
        if (refused) return wrong(`line ${refused.line}: ${refused.problem}`);
        if (tests.length === 0) return checks.close(TESTS);
        const main = testMain(tests.map(({ name }) => name));

        const source = { text: document.text, firstLine, there: toolchain.there };
        const result = await toolchain.compileTests(compiled(source), given, main, signal);
        const linked = result.ok ? await toolchain.link(result, signal) : result;
        if (!result.ok || !linked.ok) {
          const output = linked.ok ? "" : linked.output;
          // Where both have mistakes, those of the tests may come from the reader's.
          const mistakes = said(output, TESTS, toolchain.there);
          const own = diagnostics(output, source).length > 0;
          return mistakes !== "" && !own ? wrong(mistakes) : failed(output, source);
        }

        const places: Diagnostic[] = [];
        let code = "ok" as "ok" | "error";
        for (let first = 0; first < tests.length; ) {
          const report = new Report(checks);
          const files = system();
          files.watch(REPORT, (bytes) => report.write(bytes));
          let errors = "";
          const decoder = new TextDecoder();
          const js = result.imports.has("syscall/js");
          const restore = js ? shareGlobals() : undefined;
          let ended: Ended;
          try {
            ended = await run({
              module: linked.program,
              argv: ["main", String(first)],
              ...environment,
              files,
              stdio: {
                // What the program prints is not shown (docs/plan.md L67).
                write: (stream, bytes) => {
                  if (stream === 2)
                    errors = (errors + decoder.decode(bytes, { stream: true })).slice(-KEPT);
                },
                read: async () => new Uint8Array(0),
              },
              alone: !js,
              signal,
            });
          } finally {
            restore?.();
          }
          if (ended.asleep !== undefined) errors += asleep(ended.asleep).text;
          // 1 is what `testing` ends with where a test failed.
          const died =
            ended.asleep !== undefined || ended.code > 1 || report.waiting || report.started === 0;
          const why = died
            ? (lastWords(errors) ?? `the program ended here: exit status ${ended.code}`)
            : undefined;
          const place = died ? stopped(errors, source) : undefined;
          if (place && !places.some((p) => JSON.stringify(p) === JSON.stringify(place)))
            places.push(place);
          report.end(why);
          if (report.started === 0) {
            // It never came to the tests: a variable or an `init`, of the program or of the tests.
            code = place ? "error" : wrong(why ?? "");
            break;
          }
          first += report.started;
        }
        if (code === "ok") code = checks.close(TESTS);
        return { status: code, items: places.length > 0 ? [listed(places)] : [] };
      },

      assembly: async (context) => {
        const { source, result } = await compile(context, ["-S"]);
        if (!result.ok) return failed(result.output, source);
        return { status: "ok", items: assembly(result.output, source) };
      },

      optimizer: async (context) => {
        const { source, result } = await compile(context, ["-m"]);
        if (!result.ok) return failed(result.output, source);
        const found = decisions(result.output, source);
        return { status: "ok", items: found.length > 0 ? [listed(found)] : [] };
      },
    },
  });
}

const world = (
  globalThis as unknown as { playground: { starting(promise: PromiseLike<unknown>): void } }
).playground;
world.starting(
  Promise.all([
    loadToolchain(),
    fetch("config.json").then((r) => r.json() as Promise<{ outputs: OutputDecl[] }>),
  ]).then(([toolchain, { outputs }]) => start(toolchain, outputs)),
);
