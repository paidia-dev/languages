/**
 * Ruby built for WASI (ruby.wasm: CRuby, modules/languages/_ruby/wasm.nix) on the languages' WASI host
 * (../wasi.ts), used two ways (./playground.c):
 *
 *   runProgram    `ruby main.rb …`, from start to exit, a fresh instance each time
 *   serveScript   one instance that stays and answers calls: the language worker's
 *
 * The file system: Ruby's library under `/usr/lib/ruby`, the package's scripts under
 * `/playground`, the program in `/`, which is the current directory, and an empty `/tmp`. It has no
 * symbolic links and no modes. The standard streams are not terminals.
 */
import { canWait, Files, STACK_FULL, timeOfDay, Wasi } from "../wasi.ts";

/** The files of a bundle, as the build writes them (./library.ts): path to text. */
export type Bundle = Record<string, string>;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** A file system with an empty `/tmp`, whose files have the time of day. */
export function newFiles(): Files {
  const files = new Files(Number.POSITIVE_INFINITY, timeOfDay());
  files.root.entries.set("tmp", files.directory());
  return files;
}

/** Adds `added`, texts or bytes. Each is a copy: a program may write to it. */
export function addFiles(files: Files, added: Record<string, string | Uint8Array>): void {
  for (const [path, data] of Object.entries(added))
    files.write(path, typeof data === "string" ? data : data.slice());
}

/** The text of a file, or `undefined` if there is none. */
export function readFile(files: Files, path: string): string | undefined {
  const data = files.read(path);
  return data && decoder.decode(data);
}

export interface Host {
  /** Called with each piece the program writes. */
  write(stream: "stdout" | "stderr", bytes: Uint8Array): void;
  /** Called when the program goes to sleep, which holds the whole worker. */
  idle?(): void;
  /** Gives the reader's next line, or null at the end, where the program was given no input. */
  ask?(): Promise<string | null>;
}

/** The module stopped instead of Ruby ending. */
export class Trap extends Error {
  /**
   * Whether the stack is known to be full: the browser's, or a buffer Asyncify saves the module's in.
   * Otherwise the memory may be, or Ruby failed: nothing says which.
   */
  readonly deep: boolean;
  constructor(message: string, deep = false, options?: ErrorOptions) {
    super(message, options);
    this.deep = deep;
  }
}

/** What an error out of the module means: a `Trap` where a browser says that the module stopped. */
function trapped(instance: WebAssembly.Instance, error: unknown): unknown {
  // Chromium and WebKit throw a RangeError when the stack is full, Firefox an InternalError.
  const stack = error instanceof Error && STACK_FULL.test(error.message);
  if (!stack && !(error instanceof WebAssembly.RuntimeError)) return error;
  return new Trap(error.message, stack || overfull(instance), { cause: error });
}

/** Whether Asyncify saved more of the stack than its buffer holds: its own check then fails again. */
function overfull(instance: WebAssembly.Instance): boolean {
  try {
    (instance.exports as unknown as Exports).asyncify_stop_unwind();
    return false;
  } catch {
    return true;
  }
}

interface Exports {
  memory: WebAssembly.Memory;
  asyncify_stop_unwind(): void;
  pg_alloc(size: number): number;
  pg_call(length: number): number;
  pg_answer(): number;
}

function load(
  module: WebAssembly.Module,
  files: Files,
  args: string[],
  stdin: string,
  { write, idle, ask }: Host,
): { wasi: Wasi; instance: WebAssembly.Instance } {
  const wasi = new Wasi({
    files,
    args: ["ruby", ...args],
    env: { LANG: "C.UTF-8", HOME: "/" },
    timeOfDay: files.now,
    throwsAtExit: true,
    piped: true,
    stdin: { rest: encoder.encode(stdin) },
    write: (stream, bytes) => write(stream === 1 ? "stdout" : "stderr", bytes),
    ...(idle ? { beforeSleep: idle } : {}),
    ...(ask ? { ask } : {}),
  });
  const instance = new WebAssembly.Instance(module, {
    wasi_snapshot_preview1: wasi.imports as WebAssembly.ModuleImports,
  });
  return { wasi, instance };
}

/** The exit code of a module that ended; throws `Trap` if it stopped. */
function ended(instance: WebAssembly.Instance, how: ReturnType<Wasi["run"]>): number {
  if ("status" in how) return how.status;
  throw trapped(instance, how.error);
}

/**
 * Runs `ruby` with `args` to its end and gives its exit code. Without `stdin` the program asks for each
 * line, if the host has an `ask` and the browser can suspend it (JSPI). Where it can, a program with
 * `stdin` runs the same way: in Chromium its stack is then larger. Throws `Trap` if the module stopped.
 */
export async function runProgram(
  module: WebAssembly.Module,
  files: Files,
  args: string[],
  stdin: string,
  { ask, ...host }: Host,
): Promise<number> {
  const asks = ask && stdin === "" ? { ...host, ask } : host;
  const { wasi, instance } = load(module, files, args, stdin, asks);
  return ended(instance, canWait ? await wasi.runWaiting(instance) : wasi.run(instance));
}

/**
 * Starts `ruby` on a script that sets `$pg_call`, a proc from string to string, and gives the
 * function that calls it. A call that raises throws an `Error` with Ruby's message; a `Trap` ends
 * the instance.
 */
export function serveScript(
  module: WebAssembly.Module,
  files: Files,
  args: string[],
  host: Host,
): (request: string) => string {
  const { wasi, instance } = load(module, files, ["--serve", ...args], "", host);
  const code = ended(instance, wasi.run(instance));
  if (code !== 0) throw new Error(`Ruby ended with status ${code}`);
  const ruby = instance.exports as unknown as Exports;
  const call = (length: number) => {
    try {
      return ruby.pg_call(length);
    } catch (error) {
      throw trapped(instance, error);
    }
  };
  return (request) => {
    const bytes = encoder.encode(request);
    const at = ruby.pg_alloc(bytes.length);
    if (at === 0) throw new Trap("out of memory");
    new Uint8Array(ruby.memory.buffer).set(bytes, at);
    const length = call(bytes.length);
    const size = length < 0 ? -length - 1 : length;
    const start = ruby.pg_answer();
    if (start === 0) throw new Trap("out of memory");
    const answer = decoder.decode(new Uint8Array(ruby.memory.buffer, start, size));
    if (length < 0) throw new Error(answer);
    return answer;
  };
}
