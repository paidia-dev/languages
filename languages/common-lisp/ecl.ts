/**
 * Embeddable Common Lisp as WebAssembly (modules/languages/_common-lisp/ecl.nix), started and
 * called: `ecl.js` is Emscripten's loader, which defines `createEcl`, and `driver.lisp` what is
 * asked of the Lisp.
 */
import type { Stream } from "../print.ts";

/** The most memory a program's data can take. */
const HEAP = 512 * 1024 * 1024;

/** How many calls one of the browser's stacks holds before the next goes on in another. */
const CALLS = 200;
/** After so many in a row that needed no other stack, as those of a loop there, each further one */
const FEW = 8;
/** gives the present stack room for so many more, */
const MORE = 25;
/**
 * up to so many. Calls of another kind can fill a stack with fewer. So `CALLS` holds again after one
 * that did need another stack, and at each form of the program.
 */
const MOST = 500;
/** How many stacks a program has at most. */
const STACKS = 50;

interface Emscripten {
  FS: {
    getStream(fd: number): { stream_ops: object };
    mkdir(path: string): void;
    mkdirTree(path: string): void;
    chdir(path: string): void;
    unlink(path: string): void;
    writeFile(path: string, data: string | Uint8Array): void;
    readFile(path: string): Uint8Array;
  };
  ccall(name: string, returns: null, types: string[], args: unknown[]): void;
  HEAPU8: Uint8Array;
  _malloc(size: number): number;
  /** Sends what the program printed; what it printed as errors too if `errors`. */
  _pg_flush(errors: boolean): void;
  /** How many calls there are now. */
  _pg_depth(): number;
  /** The present stack holds so many calls, if there is another after it, and began at so many. */
  _pg_stack(calls: number, began: number): void;
  _pg_deepest(): void;
}

declare function createEcl(
  options: Record<string, unknown> & {
    instantiateWasm(
      imports: WebAssembly.Imports,
      done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void,
    ): object;
  },
): Promise<Emscripten>;

/** What ECL needs beside its loader. */
export interface Files {
  module: WebAssembly.Module;
  /** `driver.lisp`. */
  driver: Uint8Array;
  /** The documentation strings and the parameters of its functions. */
  help: Uint8Array;
  /** Other files of ECL's folder, where `require` and `load` look, by their paths in it. */
  more?: Record<string, Uint8Array>;
}

/** Where what a program prints goes, and what the driver tells. */
export interface Host {
  print(stream: Stream, text: string): void;
  told(what: string, text: string): void;
  /** The program sleeps next. */
  waiting?(): void;
  /** The next line of the input for a program that was given no text, null at its end. */
  input?(): Promise<string | null>;
}

/**
 * How a call ended if not by returning: `exit` with a code, or what the engine threw. Of a full stack
 * `deep` is how many calls there were, and `here` how many of them the browser's last stack held.
 */
export type Ending = { exit: number } | { deep: number; here: number } | { crash: string };

export interface Ecl {
  /** Calls a function of the driver. */
  call(name: string, request: string): Promise<Ending | undefined>;
  /** A file of ECL's folder. */
  file(path: string): Uint8Array;
}

type Entry = (...given: number[]) => number;
type Waiting = (...given: number[]) => Promise<number>;

/**
 * WebAssembly's stack switching, which not every browser has: `promising` runs a function on a stack
 * of its own, and WebAssembly that calls a `Suspending` one waits for its promise.
 */
const { promising, Suspending } = WebAssembly as unknown as {
  promising?: (entry: Entry) => Waiting;
  Suspending?: new (call: Waiting) => WebAssembly.ImportValue;
};
/** Without it the function runs on the worker's own stack, about half as large. */
const onStack = (entry: Entry): Waiting =>
  promising?.(entry) ?? (async (...given) => entry(...given));

/** Whether it says that a stack of the browser's is full. */
const isFull = (error: unknown) =>
  error instanceof RangeError || /recursion|call stack/i.test(String(error));

const charactersOf = (text: string) =>
  Uint32Array.from(text, (character) => character.codePointAt(0) ?? 0);

export async function startEcl({ module, driver, help, more }: Files, host: Host): Promise<Ecl> {
  let instance: WebAssembly.Instance | undefined;
  let fatal = "";
  /**
   * The present stack: which it is, how many calls it holds, how many there were before it, and how
   * many in a row went on in another that needed no further one.
   */
  let stack = { index: 1, calls: CALLS, began: 0, short: 0 };
  /** The last that was begun. */
  let last = 1;
  /** How many calls the stack held that was full. */
  let here: number | undefined;
  const use = (next: typeof stack) => {
    stack = next;
    ecl._pg_stack(next.index < STACKS ? next.calls : 0, next.began);
  };
  /** A call of ECL's interpreter that goes on in another stack (playground.c). */
  const deeper: Waiting = async (...given) => {
    const mine = stack;
    last = mine.index + 1;
    use({ index: last, calls: CALLS, began: ecl._pg_depth(), short: 0 });
    // WebKit has one stack, and puts away what waits: that is so only after this function returned.
    await undefined;
    try {
      return await onStack(instance?.exports["pg_apply"] as Entry)(...given);
    } catch (error) {
      if (isFull(error)) here ??= ecl._pg_depth() - stack.began;
      throw error;
    } finally {
      if (last > mine.index + 1) Object.assign(mine, { calls: CALLS, short: 0 });
      else if (++mine.short > FEW) mine.calls = Math.min(mine.calls + MORE, MOST);
      use(mine);
    }
  };
  /** What the program reads next, in ECL's memory: how many characters, and those. */
  const asked: Waiting = async () => {
    const line = await host.input?.();
    if (line === null || line === undefined) return 0;
    const characters = charactersOf(line);
    const given = new Uint32Array(1 + characters.length);
    given[0] = characters.length;
    given.set(characters, 1);
    return written(given);
  };
  const ecl = await createEcl({
    instantiateWasm(imports, done) {
      if (Suspending)
        Object.assign(imports["env"] ?? {}, {
          deeper: new Suspending(deeper),
          asked: new Suspending(asked),
        });
      void WebAssembly.instantiate(module, imports).then((made) => {
        instance = made;
        done(made, module);
      });
      return {};
    },
    onAbort: (why: unknown) => {
      fatal ||= String(why);
    },
    told: (what: string, text: string) => {
      if (Suspending && what === "form") use({ ...stack, calls: CALLS, short: 0 });
      host.told(what, text);
    },
    waiting: () => host.waiting?.(),
  });

  for (const [fd, stream] of [
    [1, "stdout"],
    [2, "stderr"],
  ] as const) {
    const decoder = new TextDecoder();
    const file = ecl.FS.getStream(fd);
    file.stream_ops = {
      ...file.stream_ops,
      write(_: unknown, bytes: Uint8Array, offset: number, length: number) {
        // What was printed first is seen first.
        if (fd === 2) ecl._pg_flush(false);
        host.print(
          stream,
          decoder.decode(new Uint8Array(bytes.buffer, offset, length), { stream: true }),
        );
        return length;
      },
    };
  }

  // ECL takes the folder it starts in for its own, where the documentation strings are.
  ecl.FS.mkdir("/ecl");
  ecl.FS.writeFile("/ecl/help.doc", help);
  ecl.FS.writeFile("/ecl/driver.lisp", driver);
  for (const [path, data] of Object.entries(more ?? {})) {
    const folder = path.lastIndexOf("/");
    if (folder > 0) ecl.FS.mkdirTree(`/ecl/${path.slice(0, folder)}`);
    ecl.FS.writeFile(`/ecl/${path}`, data);
  }
  ecl.FS.chdir("/ecl");
  ecl.ccall("pg_boot", null, ["number"], [HEAP]);
  // Loaded, and nothing a program can ask for.
  ecl.FS.unlink("/ecl/driver.lisp");
  if (Suspending) use(stack);

  const written = (numbers: Uint8Array | Uint32Array) => {
    const at = ecl._malloc(numbers.byteLength);
    ecl.HEAPU8.set(new Uint8Array(numbers.buffer, numbers.byteOffset, numbers.byteLength), at);
    return at;
  };
  const call = onStack(instance?.exports["pg_call"] as Entry);

  return {
    file: (path) => ecl.FS.readFile(`/ecl/${path}`),
    async call(name, request) {
      here = undefined;
      const characters = charactersOf(request);
      const entry = new TextEncoder().encode(`playground::${name}\0`);
      try {
        await call(written(entry), written(characters), characters.length);
        return undefined;
      } catch (error) {
        // Firefox throws a string when it has no memory.
        const { name, message, status } = (
          error instanceof Object ? error : new Error(String(error))
        ) as Error & { status?: number };
        // C's `exit' does not, as Emscripten has it.
        ecl._pg_flush(true);
        if (name === "ExitStatus") return { exit: status ?? 0 };
        if (isFull(error)) {
          const deep = ecl._pg_depth();
          ecl._pg_deepest();
          return { deep, here: here ?? deep };
        }
        return { crash: fatal || message };
      }
    },
  };
}
