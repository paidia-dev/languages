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
import { parseReports, type Report } from "./messages.ts";

interface Stream {
  fd: number;
}

interface FileSystem {
  mkdir(path: string): void;
  chdir(path: string): void;
  writeFile(path: string, data: string | Uint8Array): void;
  unlink(path: string): void;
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

/** Settings of the command line; the others are PHP's own defaults. */
const SETTINGS = [
  // Messages go to standard error, once: the default prints them on the output and logs them too.
  "display_errors=stderr",
  "log_errors=0",
];

export interface RunOptions {
  /** Files beside the program, by name. */
  files?: Record<string, string>;
  /** Names of `files` that run before the program, in order. */
  before?: string[];
  stdin?: string;
  argv?: string[];
  write: Write;
}

export interface Php {
  run(code: string, options: RunOptions): Outcome;
  /** `php -l`: compiles the program and runs nothing. May be called again. */
  lint(code: string): Outcome;
}

/** A device that takes what is written to it as text. */
function sink(fs: FileSystem, minor: number, path: string, write: (text: string) => void) {
  const decoder = new TextDecoder();
  const device = fs.makedev(64, minor);
  fs.registerDevice(device, {
    open() {},
    close() {},
    read: () => 0,
    write(_stream: Stream, buffer: ArrayBufferView, offset: number, length: number) {
      const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset + offset, length);
      write(decoder.decode(bytes, { stream: true }));
      return length;
    },
  });
  fs.mkdev(path, device);
  return () => write(decoder.decode());
}

/** Starts instances of `module`, compiled from `php.wasm`, with the loader's `create`. */
export function instances(create: CreatePhp, module: WebAssembly.Module): () => Promise<Php> {
  return async () => {
    const php = await create({
      preRun: [
        // The C library's allocator, not PHP's own (_php/php.nix says why), with PHP's own list
        // of what a program holds: it keeps the memory limit, and frees all at the end.
        ({ ENV }) => Object.assign(ENV, { USE_ZEND_ALLOC: "0", USE_TRACKED_ALLOC: "1" }),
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

    return {
      run(code, options) {
        // The three streams in their order: each `open` takes the lowest number that is free.
        for (const fd of [0, 1, 2]) fs.close(fs.getStream(fd));
        fs.writeFile("/dev/input", options.stdin ?? "");
        fs.open("/dev/input", "r");
        fs.unlink("/dev/input");
        const flush = (["stdout", "stderr"] as const).map((name, i) => {
          const end = sink(fs, i, `/dev/pg-${name}`, (text) => {
            if (text !== "") options.write(name, text);
          });
          fs.open(`/dev/pg-${name}`, "w");
          return end;
        });

        for (const [name, text] of Object.entries(options.files ?? {}))
          fs.writeFile(`${DIRECTORY}/${name}`, text);
        fs.writeFile(MAIN, code);
        const settings = [...SETTINGS];
        if (options.before?.length) {
          const requires = options.before.map((name) => `require ${JSON.stringify(name)};`);
          fs.writeFile("/tmp/before.php", `<?php ${requires.join(" ")}`);
          settings.push("auto_prepend_file=/tmp/before.php");
        }
        const line = ["php", ...settings.flatMap((s) => ["-d", s]), "main.php"];
        for (const argument of [...line, ...(options.argv ?? [])]) call("pg_argument", argument);
        try {
          return { status: call("pg_run"), reports: reports() };
        } catch (error) {
          // C's own `exit`, which PHP calls when it cannot go on.
          const status = (error as { status?: unknown }).status;
          if (typeof status !== "number") throw error;
          return { status: status === 0 ? 1 : status, reports: reports() };
        } finally {
          for (const end of flush) end();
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
  // The loader asks for the worker's location; a worker made from a blob: URL has one, the
  // conformance kit's world does not.
  const scope = globalThis as unknown as { location?: unknown; createPhp?: CreatePhp };
  if (scope.location === undefined)
    Object.defineProperty(scope, "location", { value: { href: "blob:null/php" } });
  importScripts("php.js");
  const bytes = await fetch("php.wasm").then((r) => r.arrayBuffer());
  return instances(scope.createPhp as CreatePhp, await WebAssembly.compile(bytes));
}
