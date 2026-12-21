/**
 * The run worker of the Go package. Every output starts with Go's own compiler (./toolchain.ts):
 *
 * - `run` links the program and runs it in this worker (./process.ts): goroutines take turns on its
 *   one thread, and a sleep or a read lets the worker go on.
 *   - What it writes comes as it runs, as `text/x-ansi`, standard error apart.
 *   - It reads the reader's input text, or, where the page gives none, asks for each line as it
 *     needs it (`playground/input`); its arguments are `os.Args[1:]`.
 *   - It has files of its own, in memory, in an empty directory, gone with the run.
 *   - An exit code other than 0 ends the output as `go run` does, with `exit status 1`; a panic and
 *     a deadlock with the runtime's own message and goroutine trace, and a diagnostic at the line.
 * - `assembly` is what the compiler generates for the reader's functions (`-S`, ./assembly.ts).
 * - `optimizer` is what it decided on the way: calls inlined, values moved to the heap (`-m`).
 *
 * Nothing can interrupt a program that computes and never waits: it is the host's timeout, which
 * restarts this worker (the framework's docs/protocol.md §4.4).
 */
import type { OutputDecl } from "@paidia/protocol";
import { type ProduceContext, serve } from "@paidia/worker";
import { assembly } from "./assembly.ts";
import { Files, type Stdio } from "./files.ts";
import { compiled, decisions, failure, listed, MAIN, type Source, stopped } from "./messages.ts";
import { run } from "./process.ts";
import { loadToolchain, type Toolchain } from "./toolchain.ts";

/** How often what a program writes is sent, in ms; its first write at once. */
const FLUSH_MS = 40;
/** How much of standard error is kept to find where the program stopped, in characters. */
const KEPT = 64 * 1024;

const encoder = new TextEncoder();

/** The program's standard streams on the run's items. */
function streams({ emit, stdin, input }: ProduceContext) {
  const names = { 1: "stdout", 2: "stderr" } as const;
  const decoders = { 1: new TextDecoder(), 2: new TextDecoder() };
  let pending: { stream: 1 | 2; text: string } | undefined;
  let flushed = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let errors = "";

  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (pending === undefined) return;
    const { stream, text } = pending;
    pending = undefined;
    flushed = performance.now();
    emit([{ kind: "text/x-ansi", data: { stream: names[stream], text } }]);
  };
  const show = (stream: 1 | 2, text: string) => {
    if (text === "") return;
    if (stream === 2) errors = (errors + text).slice(-KEPT);
    if (pending !== undefined && pending.stream !== stream) flush();
    pending = { stream, text: (pending?.text ?? "") + text };
    if (performance.now() - flushed > FLUSH_MS) flush();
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
  return { stdio, show, flush, errors: () => errors };
}

function start(toolchain: Toolchain, outputs: OutputDecl[]) {
  const compile = async ({ document, firstLine, signal }: ProduceContext, flags: string[]) => {
    const source = { text: document.text, firstLine };
    const files = [{ name: MAIN, text: compiled(source) }];
    return { source, result: await toolchain.compile(files, flags, signal) };
  };
  const failed = (output: string, source: Source) => ({
    status: "error" as const,
    items: [listed(failure(output, source))],
  });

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

        const { stdio, show, flush, errors } = streams(context);
        const files = new Files();
        files.makeDirectory("/tmp");
        files.makeDirectory("/home");
        let code: number;
        try {
          code = await run({
            module: linked.program,
            argv: ["main", ...argv],
            env: { HOME: "/home", TMPDIR: "/tmp" },
            files,
            cwd: "/home",
            stdio,
            // Through `syscall/js` a program can wait for the browser's own events.
            alone: !result.imports.has("syscall/js"),
            signal,
          });
          if (code !== 0) show(2, `exit status ${code}\n`);
        } finally {
          flush();
        }
        if (code === 0) return "ok";
        const place = stopped(errors(), source);
        return { status: "error", items: place ? [listed([place])] : [] };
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
