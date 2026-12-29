/**
 * Lua's WebAssembly module (`lua.wasm`, playground.c) behind three calls:
 * parse a chunk, run one, list its bytecode. The module is standalone (no
 * Emscripten glue): its imports are `playground.library`, a file of the site's
 * libraries, `playground.tell`, a step of a program, and the few WASI and Emscripten functions Lua's C library
 * reaches: the three streams, the clocks, an empty environment and the end of
 * the process, `os.exit`. The others answer "not supported". Both workers of
 * the package bundle this file, and the build of the site's libraries runs it
 * (./libraries.ts).
 */

/** A Lua status (`LUA_OK` is 0) and the text the operation left. */
export interface Outcome {
  status: number;
  /** The error message (with a traceback for `run`), or the listing. */
  text: string;
  /** The exit status of a program that ended itself with `os.exit`. */
  exit?: number;
}

/** What a program is given, and what takes its output. */
export interface World {
  /** Receives stdout (1) and stderr (2) as they are written. */
  write(stream: number, text: string): void;
  /** What the standard input holds. */
  stdin?: string | undefined;
  /** Hears of a read that finds the input at its end. */
  atEnd?(): void;
  /** The files that `require` finds, by their paths. */
  library?: ReadonlyMap<string, string>;
  /** Watches the program: the chunk that does (steps.lua), and what hears of each place and says whether it goes on. */
  watch?: { chunk: string; tell(moment: string): boolean };
}

export interface Engine {
  /** Lua's own version, such as `Lua 5.5.1`. */
  version: string;
  /** Parses `code` as a chunk. */
  check(code: string): Outcome;
  /** Runs `code` in a fresh state, after `prelude`. */
  run(prelude: string, code: string, world: World): Outcome;
  /** The listing `luac -l -l` prints for `code`. */
  list(code: string): Outcome;
}

interface Exports {
  memory: WebAssembly.Memory;
  _initialize(): void;
  malloc(size: number): number;
  free(pointer: number): void;
  pg_check(code: number, length: number): number;
  pg_run(
    prelude: number,
    preludeLength: number,
    code: number,
    length: number,
    steps: number,
    stepsLength: number,
  ): number;
  pg_list(code: number, length: number): number;
  pg_text(): number;
  pg_text_len(): number;
  pg_version(): number;
}

/** A Lua string literal for the UTF-8 bytes of `text`. */
function luaString(text: string): string {
  let literal = '"';
  for (const byte of new TextEncoder().encode(text))
    literal +=
      byte >= 32 && byte < 127 && byte !== 34 && byte !== 92
        ? String.fromCharCode(byte)
        : `\\${String(byte).padStart(3, "0")}`;
  return `${literal}"`;
}

/**
 * The assignments that the prelude reads, before it: the arguments, and the modules of the site's
 * libraries, for the message about one that is not there.
 */
export function preamble(given: { argv?: string[] | undefined; available?: string }): string {
  return [
    `__pg_argv = { ${(given.argv ?? []).map(luaString).join(", ")} }`,
    `__pg_available = ${luaString(given.available ?? "")}`,
    "",
  ].join("\n");
}

const ENOSYS = 52;

/** Thrown through the program by `os.exit`, or by who has seen enough: no `pcall` and no coroutine of Lua's catches it. */
class Exited {
  readonly status: number;
  constructor(status: number) {
    this.status = status;
  }
}

/** One instance of the module. */
function instantiate(module: WebAssembly.Module): Engine {
  const encoder = new TextEncoder();
  const decoders = [new TextDecoder(), new TextDecoder()];
  let exports: Exports | undefined;
  let world: World = { write: () => {} };
  /** What is left of the standard input. */
  let input = new Uint8Array();
  const memory = () => new Uint8Array((exports as Exports).memory.buffer);
  const view = () => new DataView((exports as Exports).memory.buffer);

  /** The places in memory that WASI's list of `count` vectors names. */
  const pieces = (vectors: number, count: number) =>
    Array.from({ length: count }, (_, i) => {
      const start = view().getUint32(vectors + i * 8, true);
      return memory().subarray(start, start + view().getUint32(vectors + i * 8 + 4, true));
    });

  const wasi: Record<string, (...args: never[]) => unknown> = {
    fd_write: (fd: number, vectors: number, count: number, written: number) => {
      let total = 0;
      for (const piece of pieces(vectors, count)) {
        total += piece.length;
        const text = decoders[fd - 1]?.decode(piece, { stream: true });
        if (text) world.write(fd, text);
      }
      view().setUint32(written, total, true);
      return 0;
    },
    fd_read: (_fd: number, vectors: number, count: number, read: number) => {
      let total = 0;
      for (const piece of pieces(vectors, count)) {
        const part = input.subarray(0, piece.length);
        piece.set(part);
        input = input.subarray(part.length);
        total += part.length;
        if (part.length < piece.length && total === 0) world.atEnd?.();
      }
      view().setUint32(read, total, true);
      return 0;
    },
    fd_close: () => 0,
    fd_seek: () => 70,
    environ_sizes_get: (count: number, size: number) => {
      view().setUint32(count, 0, true);
      view().setUint32(size, 0, true);
      return 0;
    },
    environ_get: () => 0,
    proc_exit: (status: number) => {
      // The last byte, which is what a system keeps.
      throw new Exited(status & 0xff);
    },
    clock_time_get: (id: number, _precision: bigint, out: number) => {
      // 0 realtime; 1 monotonic; 2 and 3 process and thread CPU time.
      const ms = id === 0 ? Date.now() : performance.now();
      view().setBigUint64(out, BigInt(Math.round(ms * 1e6)), true);
      return 0;
    },
  };
  const imports: Record<string, Record<string, unknown>> = {
    playground: {
      library: (pointer: number, length: number, size: number) => {
        const path = new TextDecoder().decode(memory().subarray(pointer, pointer + length));
        const file = world.library?.get(path);
        if (file === undefined) return 0;
        const { pointer: copy, length: bytes } = put(file);
        view().setUint32(size, bytes, true);
        return copy;
      },
      tell: (pointer: number, length: number) => {
        const moment = new TextDecoder().decode(memory().subarray(pointer, pointer + length));
        if (!world.watch?.tell(moment)) throw new Exited(0);
      },
    },
    env: {},
    wasi_snapshot_preview1: wasi,
  };
  for (const { module: name, name: field } of WebAssembly.Module.imports(module)) {
    imports[name] ??= {};
    const table = imports[name] as Record<string, unknown>;
    table[field] ??=
      name === "env" && field === "emscripten_notify_memory_growth" ? () => {} : () => -ENOSYS;
  }
  const e = new WebAssembly.Instance(module, imports as WebAssembly.Imports)
    .exports as unknown as Exports;
  exports = e;
  e._initialize();

  /** Copies `text` into the module's memory; the caller frees it. */
  const put = (text: string): { pointer: number; length: number } => {
    const bytes = encoder.encode(text);
    const pointer = e.malloc(bytes.length + 1);
    memory().set(bytes, pointer);
    return { pointer, length: bytes.length };
  };
  const text = (): string => {
    const start = e.pg_text();
    return new TextDecoder().decode(memory().subarray(start, start + e.pg_text_len()));
  };
  const cString = (pointer: number): string => {
    const m = memory();
    let end = pointer;
    while (m[end] !== 0) end++;
    return new TextDecoder().decode(m.subarray(pointer, end));
  };

  return {
    version: cString(e.pg_version()),
    check(code) {
      const c = put(code);
      try {
        const status = e.pg_check(c.pointer, c.length);
        return { status, text: text() };
      } finally {
        e.free(c.pointer);
      }
    },
    run(prelude, code, given) {
      const p = put(prelude);
      const c = put(code);
      const w = given.watch && put(given.watch.chunk);
      world = given;
      input = encoder.encode(given.stdin ?? "");
      try {
        const status = e.pg_run(
          p.pointer,
          p.length,
          c.pointer,
          c.length,
          w?.pointer ?? 0,
          w?.length ?? 0,
        );
        return { status, text: text() };
      } finally {
        // What a decoder still holds is an incomplete character at the end.
        for (const [i, decoder] of decoders.entries()) {
          const rest = decoder.decode();
          if (rest) given.write(i + 1, rest);
        }
        world = { write: () => {} };
        e.free(p.pointer);
        e.free(c.pointer);
        if (w) e.free(w.pointer);
      }
    },
    list(code) {
      const c = put(code);
      try {
        const status = e.pg_list(c.pointer, c.length);
        return { status, text: text() };
      } finally {
        e.free(c.pointer);
      }
    },
  };
}

/**
 * Loads the module from its bytes. A call that throws (a trap, the host's own
 * stack overflow in deep C recursion, or `os.exit`) leaves the instance's stack pointer
 * and heap in an unknown state, so the next call starts on a fresh instance.
 */
export async function loadEngine(bytes: BufferSource): Promise<Engine> {
  const module = await WebAssembly.compile(bytes);
  let current = instantiate(module);
  const guarded = <T>(call: (instance: Engine) => T): T => {
    try {
      return call(current);
    } catch (error) {
      current = instantiate(module);
      throw error;
    }
  };
  return {
    version: current.version,
    check: (code) => guarded((i) => i.check(code)),
    run: (...given) => {
      try {
        return guarded((i) => i.run(...given));
      } catch (error) {
        if (error instanceof Exited) return { status: 0, text: "", exit: error.status };
        throw error;
      }
    },
    list: (code) => guarded((i) => i.list(code)),
  };
}
