/**
 * Embeddable Common Lisp as WebAssembly (modules/languages/_common-lisp/ecl.nix), started and
 * called: `ecl.js` is Emscripten's loader, which defines `createEcl`, and `driver.lisp` what is
 * asked of the Lisp.
 */
import type { Stream } from "../print.ts";

/** The most memory a program's data can take. */
const HEAP = 512 * 1024 * 1024;

interface Emscripten {
  FS: {
    getStream(fd: number): { stream_ops: object };
    mkdir(path: string): void;
    mkdirTree(path: string): void;
    chdir(path: string): void;
    writeFile(path: string, data: string | Uint8Array): void;
    readFile(path: string): Uint8Array;
  };
  ccall(name: string, returns: null, types: string[], args: unknown[]): void;
  HEAPU8: Uint8Array;
  _malloc(size: number): number;
  /** Sends what the program printed; what it printed as errors too if `errors`. */
  _pg_flush(errors: boolean): void;
  _pg_depth(): number;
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
}

/** How a call ended if not by returning: `exit` with a code, or what the engine threw. */
export type Ending = { exit: number } | { deep: number } | { crash: string };

export interface Ecl {
  /** Calls a function of the driver. */
  call(name: string, request: string): Promise<Ending | undefined>;
  /** A file of ECL's folder. */
  file(path: string): Uint8Array;
}

type Entry = (name: number, text: number, length: number) => unknown;

/** WebAssembly's stack switching: the function runs on a stack of its own, about twice as large. */
const { promising } = WebAssembly as unknown as {
  promising?: (entry: unknown) => (...given: number[]) => Promise<unknown>;
};

export async function startEcl({ module, driver, help, more }: Files, host: Host): Promise<Ecl> {
  let instance: WebAssembly.Instance | undefined;
  let fatal = "";
  const ecl = await createEcl({
    instantiateWasm(imports, done) {
      void WebAssembly.instantiate(module, imports).then((made) => {
        instance = made;
        done(made, module);
      });
      return {};
    },
    onAbort: (why: unknown) => {
      fatal ||= String(why);
    },
    told: (what: string, text: string) => host.told(what, text),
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

  const written = (numbers: Uint8Array | Uint32Array) => {
    const at = ecl._malloc(numbers.byteLength);
    ecl.HEAPU8.set(new Uint8Array(numbers.buffer, numbers.byteOffset, numbers.byteLength), at);
    return at;
  };
  const enter = instance?.exports["pg_call"] as Entry;
  const call = promising
    ? promising(enter)
    : async (...given: Parameters<Entry>) => enter(...given);

  return {
    file: (path) => ecl.FS.readFile(`/ecl/${path}`),
    async call(name, request) {
      const characters = Uint32Array.from(request, (character) => character.codePointAt(0) ?? 0);
      const entry = new TextEncoder().encode(`playground::${name}\0`);
      try {
        await call(written(entry), written(characters), characters.length);
        return undefined;
      } catch (error) {
        const { name, message, status } = error as Error & { status?: number };
        // C's `exit' does not, as Emscripten has it.
        ecl._pg_flush(true);
        if (name === "ExitStatus") return { exit: status ?? 0 };
        if (error instanceof RangeError || /recursion|call stack/i.test(message)) {
          const depth = ecl._pg_depth();
          ecl._pg_deepest();
          return { deep: depth };
        }
        return { crash: fatal || message };
      }
    },
  };
}
