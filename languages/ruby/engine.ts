/**
 * Ruby built for WASI (ruby.wasm: CRuby, modules/languages/_ruby/wasm.nix) in an in-memory file
 * system, used two ways (./playground.c):
 *
 *   runProgram    `ruby main.rb …`, from start to exit, a fresh instance each time
 *   serveScript   one instance that stays and answers calls: the language worker's
 *
 * The file system: Ruby's library under `/usr/lib/ruby`, the package's scripts under
 * `/playground`, the program in `/`, which is the current directory, and an empty `/tmp`.
 * The standard streams are not terminals.
 */
import {
  ConsoleStdout,
  Directory,
  File,
  type Inode,
  OpenFile,
  PreopenDirectory,
  WASI,
} from "@bjorn3/browser_wasi_shim";
import { touch } from "./files.ts";

/** The files of a bundle, as the build writes them (./library.ts): path to text. */
export type Bundle = Record<string, string>;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * Adds `files`, texts or bytes, to the tree `root`, with the directories they need. Each is a copy: a
 * program may write to it.
 */
export function addFiles(
  root: Map<string, Inode>,
  files: Record<string, string | Uint8Array>,
): void {
  for (const [path, data] of Object.entries(files)) {
    const parts = path.split("/").filter(Boolean);
    const name = parts.pop();
    if (name === undefined) continue;
    let directory = root;
    for (const part of parts) {
      let next = directory.get(part);
      if (!(next instanceof Directory)) {
        next = new Directory(new Map());
        directory.set(part, next);
      }
      directory = (next as Directory).contents;
    }
    directory.set(
      name,
      touch(new File(typeof data === "string" ? encoder.encode(data) : data.slice())),
    );
  }
}

/** A file that hands on what is written to it, each piece as it comes. */
export class ToldFile extends File {
  readonly #told: (text: string) => void;

  constructor(told: (text: string) => void) {
    super([]);
    this.#told = told;
  }

  path_open() {
    const decoder = new TextDecoder();
    const told = (bytes: Uint8Array) => this.#told(decoder.decode(bytes, { stream: true }));
    return { ret: 0, fd_obj: new ConsoleStdout(told) };
  }
}

/** The text of a file of the tree, or `undefined` if there is none. */
export function readFile(root: Map<string, Inode>, path: string): string | undefined {
  let at: Inode | undefined = new Directory(root);
  for (const part of path.split("/").filter(Boolean))
    at = at instanceof Directory ? at.contents.get(part) : undefined;
  return at instanceof File ? decoder.decode(at.data) : undefined;
}

export interface Host {
  /** Called with each piece the program writes. */
  write(stream: "stdout" | "stderr", bytes: Uint8Array): void;
  /** Called when the program goes to sleep, which holds the whole worker. */
  idle?(): void;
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

/** Runs `run`, turning the ways a browser says that a module stopped into `Trap`. */
function guarded<T>(instance: WebAssembly.Instance, run: () => T): T {
  try {
    return run();
  } catch (error) {
    // Chromium and WebKit throw a RangeError when the stack is full, Firefox an InternalError.
    const stack = error instanceof Error && /call stack|recursion/i.test(error.message);
    if (!stack && !(error instanceof WebAssembly.RuntimeError)) throw error;
    throw new Trap(error.message, stack || overfull(instance), { cause: error });
  }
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

/** WASI's file type "regular file": Ruby then treats the stream as no terminal. */
const REGULAR_FILE = 4;

function start(
  module: WebAssembly.Module,
  root: Map<string, Inode>,
  args: string[],
  stdin: string,
  host: Host,
): { code: number; instance: WebAssembly.Instance } {
  const output = (stream: "stdout" | "stderr") => {
    const fd = new ConsoleStdout((bytes) => host.write(stream, bytes));
    const { fd_fdstat_get } = fd;
    fd.fd_fdstat_get = () => {
      const answer = fd_fdstat_get.call(fd);
      answer.fdstat.fs_filetype = REGULAR_FILE;
      return answer;
    };
    return fd;
  };
  const argv = ["ruby", ...args];
  const wasi = new WASI(
    argv,
    ["LANG=C.UTF-8", "HOME=/"],
    [
      new OpenFile(new File(encoder.encode(stdin))),
      output("stdout"),
      output("stderr"),
      new PreopenDirectory("/", root),
    ],
    { debug: false },
  );
  const instance: WebAssembly.Instance = new WebAssembly.Instance(module, {
    wasi_snapshot_preview1: {
      ...wasi.wasiImport,
      // The shim counts an argument's UTF-16 units here and writes its UTF-8 bytes in `args_get`.
      args_sizes_get: (count: number, size: number) => {
        const view = new DataView((instance.exports as unknown as Exports).memory.buffer);
        view.setUint32(count, argv.length, true);
        view.setUint32(size, encoder.encode(argv.join(" ")).length + 1, true);
        return 0;
      },
      poll_oneoff: (...args: never[]) => {
        host.idle?.();
        return wasi.wasiImport["poll_oneoff"]?.(...args);
      },
    } as WebAssembly.ModuleImports,
  });
  return { code: guarded(instance, () => wasi.start(instance)), instance };
}

/**
 * Runs `ruby` with `args` to its end and gives its exit code. Throws `Trap` if the module stopped.
 */
export function runProgram(
  module: WebAssembly.Module,
  root: Map<string, Inode>,
  args: string[],
  stdin: string,
  host: Host,
): number {
  return start(module, root, args, stdin, host).code;
}

/**
 * Starts `ruby` on a script that sets `$pg_call`, a proc from string to string, and gives the
 * function that calls it. A call that raises throws an `Error` with Ruby's message; a `Trap` ends
 * the instance.
 */
export function serveScript(
  module: WebAssembly.Module,
  root: Map<string, Inode>,
  args: string[],
  host: Host,
): (request: string) => string {
  const { code, instance } = start(module, root, ["--serve", ...args], "", host);
  if (code !== 0) throw new Error(`Ruby ended with status ${code}`);
  const ruby = instance.exports as unknown as Exports;
  return (request) => {
    const bytes = encoder.encode(request);
    const at = ruby.pg_alloc(bytes.length);
    if (at === 0) throw new Trap("out of memory");
    new Uint8Array(ruby.memory.buffer).set(bytes, at);
    const length = guarded(instance, () => ruby.pg_call(bytes.length));
    const size = length < 0 ? -length - 1 : length;
    const start = ruby.pg_answer();
    if (start === 0) throw new Trap("out of memory");
    const answer = decoder.decode(new Uint8Array(ruby.memory.buffer, start, size));
    if (length < 0) throw new Error(answer);
    return answer;
  };
}
