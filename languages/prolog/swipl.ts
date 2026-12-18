/**
 * Starts SWI-Prolog, built to WebAssembly by its own Emscripten build
 * (modules/languages/_prolog/swipl.nix: `swipl-web.js` with SWI-Prolog's
 * JavaScript interface, `.wasm` and `.data`: the system's image and libraries),
 * from the package's own files, and drives it through `runner.pl`. Shared by the
 * two workers (`lsp.ts`, `run.ts`).
 *
 * Each use starts a fresh instance, as the protocol asks of a run: the
 * WebAssembly module is compiled once per worker, and an instance costs
 * about 50 ms. Nothing blocks and nothing needs threads: Prolog runs
 * synchronously inside one call, so a run that never ends is the host's
 * timeout, which restarts the worker (the framework's docs/protocol.md §4.4). Standard
 * output and error are two devices of the instance's file system, read by
 * the worker as they are written.
 */
import RUNNER from "./runner.pl?raw";

/** Emscripten's module, as much of it as is used. */
interface SwiplModule {
  FS: {
    mkdir(path: string): void;
    writeFile(path: string, data: string): void;
    registerDevice(dev: number, ops: DeviceOps): void;
    makedev(major: number, minor: number): number;
    mkdev(path: string, dev: number): void;
  };
  prolog: {
    query(goal: string, bindings?: Record<string, unknown>): { once(): unknown };
  };
}

interface DeviceOps {
  open(): void;
  close(): void;
  write(stream: unknown, buffer: Uint8Array, offset: number, length: number): number;
}

type Factory = (options: Record<string, unknown>) => Promise<SwiplModule>;

const world = (
  globalThis as unknown as {
    playground: { starting(promise: PromiseLike<unknown>): void };
  }
).playground;

export type Stream = "stdout" | "stderr";

/** Where an instance's output goes. */
export interface Sink {
  write(stream: Stream, text: string): void;
}

/** The program called `halt`: its status. */
export class Halted extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`halt(${status})`);
    this.status = status;
  }
}

export interface Instance {
  /** Calls `pg_playground:<predicate>(…inputs, Json)` and parses Json. */
  call(predicate: string, ...inputs: unknown[]): unknown;
  /** Output that Prolog buffers, written out. */
  flush(): void;
}

let compiled: Promise<{ factory: Factory; module: WebAssembly.Module; image: ArrayBuffer }>;

/** Loads the runtime's files, once. Hold the worker's readiness on it. */
export function boot(): Promise<void> {
  compiled ??= (async () => {
    // A Node.js world has no WorkerGlobalScope, by which Emscripten knows a
    // worker, and no location, which it reads the worker's directory from.
    const scope = globalThis as unknown as Record<string, unknown>;
    scope["WorkerGlobalScope"] ??= function WorkerGlobalScope() {};
    scope["location"] ??= new URL("https://swipl.invalid/");
    (globalThis as unknown as { importScripts(path: string): void }).importScripts("swipl-web.js");
    const [module, image] = await Promise.all([
      fetch("swipl-web.wasm")
        .then((r) => r.arrayBuffer())
        .then((bytes) => WebAssembly.compile(bytes)),
      fetch("swipl-web.data").then((r) => r.arrayBuffer()),
    ]);
    return { factory: scope["SWIPL"] as Factory, module, image };
  })();
  const ready = compiled.then(() => {});
  world.starting(ready);
  return ready;
}

/**
 * A fresh Prolog with `files` (path to text) in its file system. `input` is what the
 * reader gave a run: `stdin` is the text `user_input` reads, `argv` the arguments after
 * `swipl` in the flag `argv`.
 */
export async function fresh(
  files: Record<string, string>,
  sink: Sink,
  input: { stdin?: string | undefined; argv?: string[] | undefined } = {},
): Promise<Instance> {
  const { factory, module, image } = await compiled;
  const module_ = await factory({
    instantiateWasm: (imports: WebAssembly.Imports, success: (i: WebAssembly.Instance) => void) => {
      void WebAssembly.instantiate(module, imports).then((instance) => success(instance));
      return {};
    },
    // The system image, instead of a request for it.
    getPreloadedPackage: () => image,
    // Output of the runtime itself, before the devices exist.
    print: (text: string) => sink.write("stdout", `${text}\n`),
    printErr: (text: string) => sink.write("stderr", `${text}\n`),
    arguments: ["-q"],
  });

  const device = (stream: Stream): DeviceOps => {
    const decoder = new TextDecoder();
    return {
      open() {},
      close() {},
      write(_stream, buffer, offset, length) {
        sink.write(
          stream,
          decoder.decode(buffer.subarray(offset, offset + length), { stream: true }),
        );
        return length;
      },
    };
  };
  const { FS } = module_;
  FS.registerDevice(FS.makedev(64, 0), device("stdout"));
  FS.registerDevice(FS.makedev(65, 0), device("stderr"));
  FS.mkdev("/dev/pgout", FS.makedev(64, 0));
  FS.mkdev("/dev/pgerr", FS.makedev(65, 0));
  FS.mkdir("/work");
  FS.writeFile("/runner.pl", RUNNER);
  FS.writeFile("/work/stdin", input.stdin ?? "");
  // Line ends are `\n`, as `splitLines` and the offsets of `runner.pl` count them.
  for (const [path, text] of Object.entries(files))
    FS.writeFile(path, text.replace(/\r\n?/g, "\n"));

  const run = (goal: string, bindings?: Record<string, unknown>): unknown => {
    try {
      return module_.prolog.query(goal, bindings).once();
    } catch (error) {
      // `halt/0,1` ends the runtime: "Program terminated with exit(N)".
      const status = /exit\((\d+)\)/.exec(String((error as Error)?.message ?? error));
      if (status) throw new Halted(Number(status[1]) & 0xff);
      throw error;
    }
  };
  run("consult('/runner.pl')");
  run("pg_playground:setup");
  run(`set_prolog_flag(argv, [swipl${(input.argv ?? []).map((a) => `, ${atom(a)}`).join("")}])`);

  return {
    flush: () => void run("pg_playground:flush"),
    call(predicate, ...inputs) {
      const names = inputs.map((_, i) => `I${i}`);
      const bindings = Object.fromEntries(inputs.map((value, i) => [`I${i}`, value]));
      const answer = run(
        `pg_playground:${predicate}(${[...names, "Json"].join(", ")})`,
        bindings,
      ) as { Json?: string; error?: boolean; message?: string } | undefined;
      if (answer?.error) throw new Error(`${predicate}: ${answer.message ?? "failed"}`);
      return answer?.Json === undefined ? undefined : JSON.parse(answer.Json);
    },
  };
}

/** `text` as a quoted Prolog atom. */
function atom(text: string): string {
  let quoted = "'";
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (char === "\\" || char === "'") quoted += `\\${char}`;
    else if (code < 32 || code === 127) quoted += `\\x${code.toString(16)}\\`;
    else quoted += char;
  }
  return `${quoted}'`;
}
