/**
 * R, built to WebAssembly (modules/languages/_r/, playground.c), for both workers: `r.js`, Emscripten's
 * loader, a classic script that defines `createR`, `r.wasm`, and the bundles of its files (files.ts).
 *
 * Each run finds R as it was after its start (state.ts): nothing of a run reaches the next. The program is
 * `/app/main.R`, run in `/app` as `Rscript main.R` does; its output and messages go to `write` as they are
 * written.
 *
 * A browser's stack is small, and R calls itself through C for most of what nests (`sapply`, a method, a
 * promise). Such calls go on in further stacks (`deeper`), so that they nest as deep as natively.
 */
import { Bundles, type Listing, Missing, type NodeSystem } from "./files.ts";
import { parseReports, type Report } from "./messages.ts";
import { pictures, savedPicture } from "./plots.ts";
import { type Loader, remember } from "./state.ts";

interface Stream {
  fd: number;
  seekable: boolean;
}

export interface FileSystem extends NodeSystem {
  mkdir(path: string): void;
  chdir(path: string): void;
  writeFile(path: string, data: string | Uint8Array): void;
  readdir(path: string): string[];
  unlink(path: string): void;
  chmod(path: string, mode: number): void;
  open(path: string, flags: string): Stream;
  close(stream: Stream): void;
  getStream(fd: number): Stream;
  makedev(major: number, minor: number): number;
  registerDevice(device: number, operations: object): void;
  mkdev(path: string, device: number): void;
}

interface Emscripten extends Loader {
  FS: FileSystem & Loader["FS"];
  /** The program's environment, which the C library copies when it starts. */
  ENV: Record<string, string>;
  ccall(name: string, returns: "string" | null, types: string[], args: unknown[]): string | null;
}

export type CreateR = (options: {
  wasmMemory: WebAssembly.Memory;
  preRun: ((r: Emscripten) => void)[];
  instantiateWasm(
    imports: WebAssembly.Imports,
    done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void,
  ): object;
}) => Promise<Emscripten>;

export type Write = (stream: "stdout" | "stderr", text: string) => void;

/** A page of a graphics device: opened, then drawn. */
export type Plot = (page: string, svg: string | undefined) => void;

const DIRECTORY = "/app";
const MAIN = "main.R";
/** Where R draws the pages of its own device (profile.R). */
const PLOTS = "/plots";

const ENVIRONMENT = {
  HOME: DIRECTORY,
  USER: "reader",
  // What most R runs in: UTF-8, and text sorted as a dictionary does.
  LANG: "en_US.UTF-8",
  TZ: "UTC",
  R_HOME: "/usr/lib/R",
  R_SHARE_DIR: "/usr/lib/R/share",
  R_INCLUDE_DIR: "/usr/lib/R/include",
  R_DOC_DIR: "/usr/lib/R/doc",
  // Where the loader looks for LAPACK, a library of its own that packages share.
  LD_LIBRARY_PATH: "/usr/lib/R/lib",
  ICU_DATA: "/usr/share/icu",
  FONTCONFIG_FILE: "/usr/share/fontconfig/fonts.conf",
  TZDIR: "/usr/share/zoneinfo",
};

/**
 * How much of its own stack R may use on one of the browser's, in bytes. Beyond it R ends a recursion with
 * an error that a program can catch ("C stack usage … is too close to the limit"); the browser would end R
 * itself. It is the same everywhere: about four fifths of what R uses when Chromium's stack for a worker,
 * the smallest, is full.
 */
const STACK = 350_000;

/** So much of R's own stack is used on one of the browser's before calls go on in another: */
const ROOM = 200_000;
/** so much more after each call there that needed no further one, for a loop there would switch each time, */
const MORE = 5000;
/** and at most so much. */
const MOST = 300_000;

type Entry = (...given: number[]) => number;
type Waiting = (...given: number[]) => Promise<number>;

/**
 * WebAssembly's stack switching, which not every browser has: `promising` runs a function on a stack of its
 * own, and WebAssembly that calls a `Suspending` one waits for its promise.
 */
const { promising, Suspending } = WebAssembly as unknown as {
  promising?: (entry: Entry) => Waiting;
  Suspending?: new (call: Waiting) => WebAssembly.ImportValue;
};

/** An instance's memory in pages of 64 kB, as r.wasm was linked for (modules/languages/_r/r.nix). */
const MEMORY = { initial: 1024, maximum: 32_768 };

export interface RunOptions {
  /** The first and the last line of the reader's code: what is before and after is the page's hidden code. */
  first: number;
  last: number;
  /** Files beside the program, by name. */
  files?: Record<string, string>;
  stdin?: string;
  argv?: string[];
  write: Write;
  plot: Plot;
}

export interface Outcome {
  /** R's exit status: 0, 1 after an error, or what `quit(status = )` gave. */
  status: number;
  reports: Report[];
  /** The pictures that the program saved beside itself (`png("a.png")`, `ggsave()`), each as SVG. */
  saved: string[];
}

export interface R {
  /**
   * Runs a program, once the one before it has ended. Throws `Missing` (files.ts), and what broke R, which
   * then has ended.
   */
  run(code: string, options: RunOptions): Promise<Outcome>;
  /** Calls a function of editor.R, with strings, and gives the string that it returns. */
  call(name: string, ...args: string[]): string;
  /** Ends it: its memory is for another. A later call throws. */
  end(): void;
  readonly hasEnded: boolean;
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
 * Memories for instances. One that has ended leaves its memory to the next: a browser does not know what a
 * memory weighs, and Chromium's worker held 100 of them (6 GB) until no other fitted.
 */
export function memories() {
  const left: WebAssembly.Memory[] = [];
  return {
    /** A memory of zeros. */
    take(): WebAssembly.Memory {
      const memory = left.pop();
      if (memory === undefined) return new WebAssembly.Memory(MEMORY);
      new Uint8Array(memory.buffer).fill(0);
      return memory;
    },
    leave(memory: WebAssembly.Memory): void {
      left.push(memory);
    },
  };
}

/** What `read` gives, or `otherwise`: a program may have removed the file or its directory. */
function attempt<T>(read: () => T, otherwise: T): T {
  try {
    return read();
  } catch {
    return otherwise;
  }
}

/** Starts instances of `module`, compiled from `r.wasm`, with the loader's `create`. */
export function instances(
  create: CreateR,
  module: WebAssembly.Module,
  bundles: Bundles,
): (env?: Record<string, string>) => Promise<R> {
  const { take, leave } = memories();
  return async (env) => {
    const wasmMemory = take();
    let hasEnded = false;
    const end = () => {
      if (!hasEnded) leave(wasmMemory);
      hasEnded = true;
    };
    let exported: Record<string, Entry> = {};
    /** A call that goes on in another stack (playground.c). */
    let begun = 0;
    const deeper: Waiting = async (evaluate, expression, rho, start, room) => {
      const mine = ++begun;
      // WebKit has one stack, and puts away what waits: that is so only after this function returned.
      await undefined;
      try {
        return await (promising as (entry: Entry) => Waiting)(exported["pg_apply"] as Entry)(
          evaluate as number,
          expression as number,
          rho as number,
          ROOM,
        );
      } finally {
        const more = begun === mine ? MORE : 0;
        exported["pg_stack"]?.(start as number, Math.min((room as number) + more, MOST));
      }
    };
    const r = await new Promise<Emscripten>((resolve, reject) => {
      create({
        wasmMemory,
        preRun: [({ ENV }) => Object.assign(ENV, ENVIRONMENT, env)],
        instantiateWasm(imports, done) {
          if (Suspending) Object.assign(imports["env"] ?? {}, { deeper: new Suspending(deeper) });
          WebAssembly.instantiate(module, imports).then(
            (instance) => {
              exported = instance.exports as typeof exported;
              done(instance, module);
            },
            // The loader does not hear of it.
            reject,
          );
          return {};
        },
      }).then(resolve, reject);
    }).catch((error: unknown) => {
      end();
      throw error;
    });
    const fs = r.FS;
    // LLVM's profiler makes it, which is in Emscripten's compiler library.
    fs.unlink("/default.profraw");
    bundles.mount(fs, "/usr");
    fs.mkdir(DIRECTORY);
    fs.chdir(DIRECTORY);

    let write: (stream: "stdout" | "stderr", bytes: Uint8Array) => void = () => {};
    let reports = "";
    let plot: Plot = () => {};
    pictures(fs, PLOTS, (page, svg) => plot(page, svg));

    // Emscripten's own are the browser's console, and here is no terminal.
    for (const fd of [0, 1, 2]) fs.close(fs.getStream(fd));
    for (const name of ["stdin", "stdout", "stderr", "tty", "tty1"]) fs.unlink(`/dev/${name}`);
    // In their order: each `open` takes the lowest number that is free. The fourth is playground.c's.
    fs.writeFile("/dev/stdin", "");
    fs.open("/dev/stdin", "r");
    openSink(fs, "/dev/stdout", 1, (bytes) => write("stdout", bytes));
    openSink(fs, "/dev/stderr", 2, (bytes) => write("stderr", bytes));
    let reader = new TextDecoder();
    openSink(fs, "/dev/reports", 3, (bytes) => {
      reports += reader.decode(bytes, { stream: true });
    });

    const call = (
      name: string,
      args: (string | number)[] = [],
      returns: "string" | null = null,
    ) => {
      if (hasEnded) throw new Error("this R has ended");
      return r.ccall(
        name,
        returns,
        args.map((a) => (typeof a === "string" ? "string" : "number")),
        args,
      );
    };
    // R starts in silence. One that lacks memory warns that it could not load `stats', and goes on without it.
    let said = "";
    write = (_, bytes) => {
      said += new TextDecoder().decode(bytes);
    };
    try {
      call("pg_start", [STACK]);
    } catch (error) {
      said ||= String(error);
    }
    if (said !== "") {
      end();
      throw new Error(`R did not start: ${said.trim()}`);
    }

    let putBack: (() => void) | undefined;
    const libraries = () =>
      Object.keys(r.LDSO.loadedLibsByName).filter((path) => path.startsWith("/usr/"));
    /** R as it was after its start, but for the libraries that programs have loaded: they stay, untouched. */
    const startAgain = () => {
      const loaded = libraries();
      putBack?.();
      const added = loaded.slice(libraries().length);
      if (putBack && added.length === 0) return;
      for (const path of added) call("pg_library", [path]);
      putBack = remember(r, wasmMemory, exported);
    };
    const run = async (code: string, options: RunOptions): Promise<Outcome> => {
      startAgain();
      reports = "";
      reader = new TextDecoder();
      for (const [name, text] of Object.entries(options.files ?? {})) {
        const path = `${DIRECTORY}/${name}`;
        fs.mkdirTree(path.slice(0, path.lastIndexOf("/")));
        fs.writeFile(path, text);
      }
      fs.writeFile(`${DIRECTORY}/${MAIN}`, code);
      // The stream is open already, and reads what the file holds now.
      const stdin = options.stdin ?? "";
      fs.writeFile("/dev/stdin", stdin);
      const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };
      const tell: Write = (stream, text) => {
        if (text !== "") options.write(stream, text);
      };
      write = (stream, bytes) => tell(stream, decoders[stream].decode(bytes, { stream: true }));
      plot = options.plot;
      delete bundles.missing;

      // What `commandArgs()` gives under Rscript.
      const program = ["/usr/lib/R/bin/exec/R", "--no-echo", "--no-restore", `--file=${MAIN}`];
      const argv = options.argv ?? [];
      for (const argument of [...program, ...(argv.length > 0 ? ["--args", ...argv] : [])])
        call("pg_argument", [argument]);
      let status: number;
      try {
        call("pg_open", [MAIN, options.first, options.last, stdin === "" ? 0 : 1]);
        if (promising) await promising(exported["pg_run"] as Entry)(ROOM);
        else call("pg_run", [0]);
        status = 0;
      } catch (error) {
        // C's own `exit', by which R ends.
        const { status: code } = error as { status?: unknown };
        if (typeof code !== "number" && bundles.missing === undefined) {
          end();
          throw error;
        }
        status = Number(code) & 255;
      } finally {
        for (const stream of ["stdout", "stderr"] as const) tell(stream, decoders[stream].decode());
      }
      // Also where R caught what a missing file threw, and went on without it.
      if (bundles.missing !== undefined) throw new Missing(bundles.missing);
      const saved = attempt(() => fs.readdir(DIRECTORY), [])
        .filter((name) => !Object.hasOwn(options.files ?? {}, name))
        .flatMap((name) => {
          const read = () => fs.readFile(`${DIRECTORY}/${name}`) as Uint8Array;
          return attempt(() => savedPicture(name, read), undefined) ?? [];
        });
      return { status, reports: parseReports(reports), saved };
    };

    return {
      run,
      call(name, ...args) {
        for (const argument of args) call("pg_argument", [argument]);
        const answer = call("pg_call", [name], "string");
        if (answer === null || answer === "") throw new Error(`${name} failed in R`);
        return answer;
      },
      end,
      get hasEnded() {
        return hasEnded;
      },
    };
  };
}

/**
 * Runs programs one after another, all in one R. Where a program broke it, the next one gets a new R.
 * Two playgrounds share a worker, and a run waits for stacks of its own (`deeper`): another one that comes
 * meanwhile has to wait. Resolves once R has started, and fails if it cannot.
 */
export async function runner(make: () => Promise<Pick<R, "run" | "hasEnded">>): Promise<R["run"]> {
  const start = () => {
    const starting = make();
    // A failure is the next run's, which tries again.
    starting.catch(() => {});
    return starting;
  };
  let r = start();
  await r;
  let turn: Promise<unknown> = Promise.resolve();
  return (code, options) => {
    const mine = turn.then(async () => {
      const own = await r.catch(() => {
        r = start();
        return r;
      });
      try {
        return await own.run(code, options);
      } finally {
        if (own.hasEnded) r = start();
      }
    });
    turn = mine.catch(() => {});
    return mine;
  };
}

export { Missing };

/** R from the package's own files, in a worker, and its bundles, `base` loaded. */
export async function loadR(): Promise<{
  /** Starts an R, with more of an environment; `PLAYGROUND_EDITOR` gives it editor.R's functions. */
  make: (env?: Record<string, string>) => Promise<R>;
  bundles: Bundles;
  /** Loads a bundle, once. */
  need: (bundle: string) => Promise<void>;
}> {
  // The loader asks for the worker's location; a worker made from a blob: URL has one, the
  // conformance kit's world does not.
  const scope = globalThis as unknown as { location?: unknown; createR?: CreateR };
  if (scope.location === undefined)
    Object.defineProperty(scope, "location", { value: { href: "blob:null/r" } });
  importScripts("r.js");
  const bytes = async (path: string) => fetch(path).then((r) => r.arrayBuffer());
  const listing = fetch("files.json").then((r) => r.json() as Promise<Listing>);
  const module = bytes("r.wasm").then((b) => WebAssembly.compile(b));
  const bundles = new Bundles(await listing);
  const loading = new Map<string, Promise<void>>();
  const need = (bundle: string) => {
    let done = loading.get(bundle);
    if (done === undefined) {
      const path = bundles.listing.bundles[bundle];
      if (path === undefined) return Promise.reject(new Error(`no bundle ${bundle}`));
      done = bytes(path).then((b) => bundles.add(bundle, new Uint8Array(b)));
      // One that failed may be asked for again.
      done.catch(() => loading.delete(bundle));
      loading.set(bundle, done);
    }
    return done;
  };
  await need("base");
  return { make: instances(scope.createR as CreateR, await module, bundles), bundles, need };
}
