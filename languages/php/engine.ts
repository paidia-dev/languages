/**
 * PHP's command-line interpreter, built to WebAssembly
 * (modules/languages/_php/php.nix, playground.c), for both workers: `php.js`,
 * Emscripten's loader, a classic script that defines `createPhp`, and
 * `php.wasm`, compiled once and instantiated afresh for each run.
 *
 * An instance has an in-memory file system that lives and dies with it. The
 * program is `/app/main.php`, run in `/app`; its standard output and error go
 * to `write` as they are written, and its standard input is a file that holds
 * the reader's text whole.
 */
import { watchInput } from "../ended.ts";
import { parseReports, type Report } from "./messages.ts";

interface Stream {
  fd: number;
  seekable: boolean;
}

export interface FileSystem {
  mkdir(path: string): void;
  mkdirTree(path: string): void;
  chdir(path: string): void;
  writeFile(path: string, data: string | Uint8Array): void;
  unlink(path: string): void;
  chmod(path: string, mode: number): void;
  open(path: string, flags: string): Stream;
  close(stream: Stream): void;
  getStream(fd: number): Stream;
  makedev(major: number, minor: number): number;
  registerDevice(device: number, operations: object): void;
  mkdev(path: string, device: number): void;
}

interface Emscripten {
  FS: FileSystem;
  /** The program's environment, which the C library copies when it starts. */
  ENV: Record<string, string>;
  ccall(name: string, returns: "number" | "string" | null, types: string[], args: unknown[]): never;
}

type CreatePhp = (options: {
  preRun: ((php: Emscripten) => void)[];
  instantiateWasm(
    imports: WebAssembly.Imports,
    done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void,
  ): object;
}) => Promise<Emscripten>;

export type Write = (stream: "stdout" | "stderr", text: string) => void;

export interface Outcome {
  /** The interpreter's exit status: 0, 255 after a fatal error, or what `exit` gave. */
  status: number;
  reports: Report[];
}

export const DIRECTORY = "/app";
export const MAIN = `${DIRECTORY}/main.php`;
/** The page's hidden code. */
export const SETUP = `${DIRECTORY}/setup.php`;

/** Settings of the command line; the others are PHP's own defaults. */
const SETTINGS = [
  // Messages go to standard error, once: the default prints them on the output and logs them too.
  "display_errors=stderr",
  "log_errors=0",
];

export interface RunOptions {
  /** Files beside the program, by name. */
  files?: Record<string, string>;
  /** Code that runs before the program, as the file `SETUP`. */
  setup?: string;
  stdin?: string;
  /** Hears of a read that finds the input at its end. */
  atEnd?(): void;
  argv?: string[];
  write: Write;
}

export interface ExecuteOptions {
  /** PHP's settings (`-d`). */
  settings: string[];
  argv?: string[];
  stdin?: string | Uint8Array;
  atEnd?(): void;
  /** What the program writes, each piece only valid during the call. */
  write(stream: "stdout" | "stderr", bytes: Uint8Array): void;
}

export interface Php {
  files: FileSystem;
  /** The command line `php -d … program argv…`, and its exit status. Once for an instance. */
  execute(program: string, options: ExecuteOptions): number;
  /** Runs a playground's program. Once for an instance. */
  run(code: string, options: RunOptions): Outcome;
  /** `php -l`: compiles the program and runs nothing. May be called again. */
  lint(code: string): Outcome;
}

/** Makes and opens the device `path`, which passes on what is written to it. */
function openSink(fs: FileSystem, path: string, minor: number, write: (bytes: Uint8Array) => void) {
  const device = fs.makedev(64, minor);
  fs.registerDevice(device, {
    // With no place in it to go to, as in a pipe: else opening it to append fails.
    open(stream: Stream) {
      stream.seekable = false;
    },
    close() {},
    read: () => 0,
    write(_stream: Stream, buffer: ArrayBufferView, offset: number, length: number) {
      write(new Uint8Array(buffer.buffer, buffer.byteOffset + offset, length));
      return length;
    },
  });
  fs.mkdev(path, device);
  fs.open(path, "w");
}

/**
 * Starts instances of `module`, compiled from `php.wasm`, with the loader's `create`; each may
 * get more environment variables.
 */
export function instances(
  create: CreatePhp,
  module: WebAssembly.Module,
): (env?: Record<string, string>) => Promise<Php> {
  return async (env) => {
    const php = await create({
      preRun: [
        // The C library's allocator, not PHP's own (_php/php.nix says why), with PHP's own list
        // of what a program holds: it keeps the memory limit, and frees all at the end. And one
        // locale for everyone, where Emscripten would name the reader's.
        ({ ENV }) =>
          Object.assign(ENV, {
            USE_ZEND_ALLOC: "0",
            USE_TRACKED_ALLOC: "1",
            LANG: "C.UTF-8",
            ...env,
          }),
      ],
      instantiateWasm(imports, done) {
        WebAssembly.instantiate(module, imports).then((instance) => done(instance, module));
        return {};
      },
    });
    const fs = php.FS;
    fs.mkdir(DIRECTORY);
    fs.chdir(DIRECTORY);
    const call = (name: string, ...args: string[]): number =>
      php.ccall(
        name,
        "number",
        args.map(() => "string"),
        args,
      );
    const reports = () => parseReports(php.ccall("pg_reports", "string", [], []));

    const execute: Php["execute"] = (
      program,
      { settings, argv = [], stdin = "", atEnd, write },
    ) => {
      // Emscripten's own are the browser's console, and here is no terminal.
      for (const fd of [0, 1, 2]) fs.close(fs.getStream(fd));
      for (const name of ["stdin", "stdout", "stderr", "tty", "tty1"]) fs.unlink(`/dev/${name}`);
      // The three streams in their order: each `open` takes the lowest number that is free.
      fs.writeFile("/dev/stdin", stdin);
      if (atEnd) watchInput(fs, "/dev/stdin", atEnd);
      fs.open("/dev/stdin", "r");
      openSink(fs, "/dev/stdout", 1, (bytes) => write("stdout", bytes));
      openSink(fs, "/dev/stderr", 2, (bytes) => write("stderr", bytes));
      // PHP would make a file of any other name (`/dev/tty`) that is opened for writing.
      fs.chmod("/dev", 0o555);

      const options = settings.flatMap((setting) => ["-d", setting]);
      for (const argument of ["php", ...options, program, ...argv]) call("pg_argument", argument);
      try {
        // A status is one byte, as in a shell.
        return call("pg_run") & 255;
      } catch (error) {
        // C's own `exit`, which PHP calls when it cannot go on.
        const { status } = error as { status?: unknown };
        if (typeof status !== "number") throw error;
        return status & 255 || 1;
      }
    };

    return {
      files: fs,
      execute,
      run(code, options) {
        for (const [name, text] of Object.entries(options.files ?? {}))
          fs.writeFile(`${DIRECTORY}/${name}`, text);
        fs.writeFile(MAIN, code);
        const settings = [...SETTINGS];
        if (options.setup !== undefined) {
          fs.writeFile(SETUP, options.setup);
          settings.push(`auto_prepend_file=${SETUP}`);
        }
        const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };
        const tell: Write = (stream, text) => {
          if (text !== "") options.write(stream, text);
        };
        try {
          const status = execute("main.php", {
            settings,
            ...(options.argv === undefined ? {} : { argv: options.argv }),
            ...(options.stdin === undefined ? {} : { stdin: options.stdin }),
            ...(options.atEnd ? { atEnd: options.atEnd } : {}),
            write: (stream, bytes) =>
              tell(stream, decoders[stream].decode(bytes, { stream: true })),
          });
          return { status, reports: reports() };
        } finally {
          for (const stream of ["stdout", "stderr"] as const)
            tell(stream, decoders[stream].decode());
        }
      },
      lint(code) {
        fs.writeFile(MAIN, code);
        return { status: call("pg_lint", MAIN), reports: reports() };
      },
    };
  };
}

/**
 * Gives out what `make` makes, each to one taker, with the next one made ahead. Two playgrounds
 * share a worker, so a second taker may come while that one is still being made: it gets another.
 * Resolves once the first is made, and fails if it cannot be.
 */
export async function ahead<T>(make: () => Promise<T>): Promise<() => Promise<T>> {
  const start = () => {
    const made = make();
    // A failure is its taker's, who may come much later.
    made.catch(() => {});
    return made;
  };
  let next = start();
  await next;
  return () => {
    const mine = next;
    next = start();
    return mine;
  };
}

/** The interpreter from the package's own files, in a worker. */
export async function loadPhp(): Promise<() => Promise<Php>> {
  const scope = globalThis as unknown as { createPhp?: CreatePhp };
  importScripts("php.js");
  const bytes = await fetch("php.wasm").then((r) => r.arrayBuffer());
  return instances(scope.createPhp as CreatePhp, await WebAssembly.compile(bytes));
}
