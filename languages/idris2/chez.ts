/**
 * Chez Scheme in a worker: `chez.js`, Emscripten's loader, a script that has to run first; and
 * `chez.wasm`, its kernel with the parts of the Idris compiler that take most of the time
 * (modules/languages/_idris2/chez.nix).
 * The compiler runs on one (./compiler.ts), and each run of the reader's program on one of its
 * own (./program.ts). `page.so` holds the procedures called here by name (./page.ss).
 */

/** Emscripten's file system, as far as it is used here. */
export interface Files {
  mkdirTree(path: string): void;
  /** With `canOwn`, the bytes are not copied. */
  writeFile(path: string, data: string | Uint8Array, options?: { canOwn: boolean }): void;
  readFile(path: string): Uint8Array;
  readdir(path: string): string[];
  stat(path: string): { mode: number };
  isDir(mode: number): boolean;
  unlink(path: string): void;
  symlink(target: string, path: string): void;
  rmdir(path: string): void;
  chdir(path: string): void;
  makedev(major: number, minor: number): number;
  registerDevice(device: number, operations: object): void;
  mkdev(path: string, device: number): void;
  open(path: string, flags: number): unknown;
  close(stream: unknown): void;
  getStream(descriptor: number): unknown;
}

interface Emscripten {
  FS: Files;
  ENV: Record<string, string | undefined>;
  ccall(name: string, returns: null, types: string[], args: unknown[]): void;
}

/** What Chez tells the page (./chez.c). All but `reply` are the program's end, so they throw. */
export interface Events {
  /** An answer of the compiler. */
  reply(text: string): void;
  /** The program ended itself. */
  exit(status: number): void;
  /** The program crashed, with Idris's words. */
  crash(why: string): void;
  /** Chez refused what the program asked. */
  error(why: string): void;
  /** The program asked for something of an operating system that a page does not have. */
  cannot(what: string): void;
}

declare function createChez(
  options: Events & {
    preRun: ((module: Emscripten) => void)[];
    instantiateWasm(
      imports: WebAssembly.Imports,
      done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void,
    ): object;
    print(text: string): void;
    printErr(text: string): void;
  },
): Promise<Emscripten>;

export interface Start {
  wasm: WebAssembly.Module;
  /** The boot files, in their order, by name. */
  boots: Record<string, Uint8Array>;
  /** `page.so`. */
  page: Uint8Array;
  environment: Record<string, string | undefined>;
  input: Uint8Array;
  /** Gets what is printed: 1 is the standard output, 2 the standard error. */
  write(stream: 1 | 2, bytes: Uint8Array): void;
  events: Events;
}

export interface Chez {
  files: Files;
  /** Calls a procedure of ./page.ss. */
  call(name: string, text: string): void;
}

const READ = 0;
const WRITE = 1;

/** Streams 0 to 2 as devices that take many bytes at once; Emscripten's own take one. */
function connect(files: Files, { input, write }: Start): void {
  let at = 0;
  const operations = [
    {
      read(_: unknown, into: Uint8Array, offset: number, length: number) {
        const bytes = input.subarray(at, at + length);
        into.set(bytes, offset);
        at += bytes.length;
        return bytes.length;
      },
    },
    ...([1, 2] as const).map((stream) => ({
      write(_: unknown, from: Uint8Array, offset: number, length: number) {
        write(stream, from.slice(offset, offset + length));
        return length;
      },
    })),
  ];
  operations.forEach((of, stream) => {
    const device = files.makedev(70, stream);
    const path = `/dev/page${stream}`;
    files.registerDevice(device, {
      open(opened: { seekable: boolean }) {
        opened.seekable = false;
      },
      ...of,
    });
    files.mkdev(path, device);
    files.close(files.getStream(stream));
    files.open(path, stream === 0 ? READ : WRITE);
    // The names a program can open it by, which lead to Emscripten's own.
    const name = `/dev/${["stdin", "stdout", "stderr"][stream]}`;
    files.unlink(name);
    files.symlink(path, name);
  });
  // What a program writes to the terminal is shown too.
  files.unlink("/dev/tty");
  files.symlink("/dev/page1", "/dev/tty");
}

export async function startChez(start: Start): Promise<Chez> {
  // The loader asks for the worker's address, which the conformance kit's world does not have.
  const scope = globalThis as unknown as { location?: unknown };
  if (scope.location === undefined)
    Object.defineProperty(scope, "location", { value: { href: "blob:null/chez" } });

  const module = await createChez({
    ...start.events,
    preRun: [(module) => Object.assign(module.ENV, start.environment)],
    instantiateWasm(imports, done) {
      WebAssembly.instantiate(start.wasm, imports).then((instance) => done(instance, start.wasm));
      return {};
    },
    // The loader's own words: only of its end, which is thrown too.
    print() {},
    printErr() {},
  });
  const files = module.FS;
  connect(files, start);
  const boots = Object.entries(start.boots).map(([name, bytes]) => {
    files.writeFile(`/${name}`, bytes, { canOwn: true });
    return `/${name}`;
  });
  module.ccall("chez_start", null, ["string"], [boots.join(" ")]);
  for (const boot of boots) files.unlink(boot);
  const call = (name: string, text: string) =>
    module.ccall("chez_call", null, ["string", "string"], [name, text]);
  files.writeFile("/page.so", start.page);
  call("load", "/page.so");
  files.unlink("/page.so");
  return { files, call };
}

/** Removes everything in a directory. */
export function empty(files: Files, directory: string): void {
  for (const name of files.readdir(directory)) {
    if (name === "." || name === "..") continue;
    const path = `${directory}/${name}`;
    if (files.isDir(files.stat(path).mode)) {
      empty(files, path);
      files.rmdir(path);
    } else files.unlink(path);
  }
}

/** What made a call throw, when it was Chez's own end: it writes the reason to its error output. */
export const isFull = (printed: string): boolean => /\bout of memory\b/.test(printed);
