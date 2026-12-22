/**
 * The worker one run has to itself (command.ts): gives a program built by Emscripten its files, its
 * arguments and its input, and sends what it says while it runs. A program holds its thread until
 * it ends, so what it says is sent from within its own calls: `event`, a write, or `tick`, which a
 * program calls now and then while it only computes.
 */
import { type FromWorker, GAVE_UP, type Job, type Said } from "./command.ts";

/** What this file uses of an Emscripten module with a file system. */
export interface Program {
  FS: {
    init(
      input: () => number | null,
      output: (byte: number) => void,
      error: (byte: number) => void,
    ): void;
    writeFile(path: string, text: string | Uint8Array): void;
    mkdirTree(path: string): void;
    chdir(path: string): void;
    makedev(major: number, minor: number): number;
    registerDevice(
      device: number,
      operations: {
        open(stream: { seekable: boolean }): void;
        close(): void;
        write(stream: object, buffer: Uint8Array, offset: number, length: number): number;
      },
    ): void;
    mkdev(path: string, device: number): void;
  };
  ENV?: Record<string, string | undefined>;
}

/** The options an Emscripten module's factory takes, of those used here. */
export interface Options {
  instantiateWasm(
    imports: WebAssembly.Imports,
    done: (instance: WebAssembly.Instance) => void,
  ): object;
  noInitialRun: boolean;
  preRun: ((module: Program) => void)[];
  onAbort(why: unknown): void;
  /** What the entry point of the package calls: a report as JSON, `full`, `tick`. */
  event(json: string): void;
  full(): boolean;
  tick(): void;
}

/**
 * So many messages a second go out one by one; past them, what is said in `WAIT_MS` goes together. A
 * message held back is heard only when the next one goes, and a program may compute for long first.
 */
const SINGLE = 500;
const WAIT_MS = 40;
/** As many characters go out at once. */
const PIECE = 1 << 16;

export interface Setup<P extends Program> {
  /** The module's factory. */
  create(options: Options & Record<string, unknown>): Promise<P>;
  /** Runs the program; its exit status. `report` says something beside its text. */
  run(program: P, job: Job, report: (event: unknown) => void): number | Promise<number>;
  /** What is sent for a report of the program, written as `json`: nothing, it, or something else. */
  event?(event: unknown, json: string): unknown[];
  /** Printed text longer than this many characters is `full`. */
  enough: number;
  /** What else the factory gets. */
  options?(job: Job): Record<string, unknown>;
}

/** What Emscripten's glue puts into a program's environment, unless each is said to be absent. */
const GLUE_ENV = ["USER", "LOGNAME", "PATH", "PWD", "HOME", "LANG", "_"];

/** Gives Emscripten's glue the worker's address, which the conformance kit's world does not have. */
export function giveAddress(): void {
  const scope = globalThis as unknown as { location?: { href: string } };
  scope.location ??= { href: "blob:null/worker" };
}

/** Why a program broke down, in plain words. */
export function plainly(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (/out of memory|bad_alloc|allocat|cannot enlarge/i.test(text)) return "out of memory";
  if (error instanceof RangeError || /stack|recursion/i.test(text))
    return "something in it is nested too deeply";
  // The program may have printed the reason.
  if (/unreachable|Aborted/.test(text)) return GAVE_UP;
  return text;
}

export function serveCommand<P extends Program>(setup: Setup<P>): void {
  const scope = globalThis as unknown as {
    onmessage: ((event: { data: Job }) => void) | null;
    postMessage(message: FromWorker): void;
  };

  scope.onmessage = ({ data: job }) => {
    scope.onmessage = null;
    let said: Said[] = [];
    let sent = Number.NEGATIVE_INFINITY;
    /** Messages sent since `second`. */
    let messages = 0;
    let second = 0;
    let waiting = 0;
    let printed = 0;
    const flush = () => {
      if (said.length === 0) return;
      scope.postMessage({ said });
      said = [];
      waiting = 0;
      messages++;
      sent = performance.now();
    };
    const tick = () => {
      const now = performance.now();
      if (now - second > 1000) {
        second = now;
        messages = 0;
      }
      if (messages < SINGLE || now - sent > WAIT_MS) flush();
    };
    const report = (event: unknown) => {
      stdout.rest();
      stderr.rest();
      said.push({ event });
      tick();
    };
    const print = (stream: "stdout" | "stderr", text: string) => {
      if (text === "") return;
      const last = said.at(-1);
      if (last && "stream" in last && last.stream === stream) last.text += text;
      else said.push({ stream, text });
      printed += text.length;
      waiting += text.length;
      if (waiting > PIECE) flush();
      else tick();
    };
    /** Gathers the bytes of one stream into lines. */
    const lines = (stream: "stdout" | "stderr") => {
      const decoder = new TextDecoder();
      const bytes = new Uint8Array(1 << 14);
      let length = 0;
      const send = (stream_: boolean) => {
        print(stream, decoder.decode(bytes.subarray(0, length), { stream: stream_ }));
        length = 0;
      };
      return {
        byte(value: number) {
          bytes[length++] = value;
          if (value === 10 || length === bytes.length) send(true);
        },
        rest: () => send(true),
        end: () => send(false),
      };
    };
    const stdout = lines("stdout");
    const stderr = lines("stderr");
    const input = new TextEncoder().encode(job.stdin);
    let read = 0;
    const settle = () => {
      stdout.end();
      stderr.end();
      flush();
    };
    const fail = (error: unknown) => {
      settle();
      scope.postMessage({ failed: plainly(error) });
    };

    setup
      .create({
        ...setup.options?.(job),
        instantiateWasm: (imports, done) => {
          WebAssembly.instantiate(job.module, imports).then(done, fail);
          return {};
        },
        noInitialRun: true,
        preRun: [
          ({ FS, ENV }) => {
            FS.init(
              () => (read < input.length ? (input[read++] ?? null) : null),
              stdout.byte,
              stderr.byte,
            );
            if (!job.env || !ENV) return;
            for (const name of GLUE_ENV) ENV[name] = undefined;
            Object.assign(ENV, job.env);
          },
        ],
        onAbort: () => {},
        event: (json) => {
          let event: unknown;
          try {
            event = JSON.parse(json);
          } catch {
            // Not JSON after all: it is text.
            return print("stdout", `${json}\n`);
          }
          for (const one of setup.event?.(event, json) ?? [event]) report(one);
        },
        full: () => printed > setup.enough,
        tick,
      })
      .then(async (program) => {
        for (const [path, text] of Object.entries(job.files)) {
          program.FS.mkdirTree(path.slice(0, path.lastIndexOf("/")) || "/");
          program.FS.writeFile(path, text);
        }
        if (job.cwd) program.FS.chdir(job.cwd);
        const status = await setup.run(program, job, report);
        settle();
        scope.postMessage({ status });
      })
      .catch(fail);
  };
}
