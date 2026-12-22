/**
 * Lua's WebAssembly module (`lua.wasm`, playground.c) behind three calls:
 * parse a chunk, run one, list its bytecode. The module is standalone (no
 * Emscripten glue): its imports are `playground.write`, the program's output,
 * `playground.library`, a file of the site's libraries, and the few WASI and
 * Emscripten functions Lua's C library reaches, which answer "not supported"
 * except the clocks, an empty environment and an empty stdin. Both workers of
 * the package bundle this file, and the build of the site's libraries runs it
 * (./libraries.ts).
 */

/** A Lua status (`LUA_OK` is 0) and the text the operation left. */
export interface Outcome {
  status: number;
  /** The error message (with a traceback for `run`), or the listing. */
  text: string;
}

export interface Engine {
  /** Lua's own version, such as `Lua 5.5.1`. */
  version: string;
  /** Parses `code` as a chunk. */
  check(code: string): Outcome;
  /**
   * Runs `code` in a fresh state; `write(1 | 2, text)` receives stdout and stderr as they are
   * written, and `require` finds the files of `library` by their paths.
   */
  run(
    prelude: string,
    code: string,
    write: (stream: number, text: string) => void,
    library?: ReadonlyMap<string, string>,
  ): Outcome;
  /** The listing `luac -l -l` prints for `code`. */
  list(code: string): Outcome;
}

interface Exports {
  memory: WebAssembly.Memory;
  _initialize(): void;
  malloc(size: number): number;
  free(pointer: number): void;
  pg_check(code: number, length: number): number;
  pg_run(prelude: number, preludeLength: number, code: number, length: number): number;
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
 * The assignments that the prelude reads, before it: what the standard input holds, the arguments,
 * and the modules of the site's libraries, for the message about one that is not there.
 */
export function preamble(given: {
  stdin?: string | undefined;
  argv?: string[] | undefined;
  available?: string;
}): string {
  return [
    `__pg_stdin = ${luaString(given.stdin ?? "")}`,
    `__pg_argv = { ${(given.argv ?? []).map(luaString).join(", ")} }`,
    `__pg_available = ${luaString(given.available ?? "")}`,
    "",
  ].join("\n");
}

const ENOSYS = 52;

/** One instance of the module. */
function instantiate(module: WebAssembly.Module): Engine {
  const encoder = new TextEncoder();
  const decoders = [new TextDecoder(), new TextDecoder()];
  let exports: Exports | undefined;
  let sink: (stream: number, text: string) => void = () => {};
  let files: ReadonlyMap<string, string> = new Map();
  const memory = () => new Uint8Array((exports as Exports).memory.buffer);
  const view = () => new DataView((exports as Exports).memory.buffer);

  const wasi: Record<string, (...args: never[]) => unknown> = {
    // Lua's C streams are not used (the prelude routes output to `write`).
    fd_write: (_fd: number, iovs: number, count: number, written: number) => {
      let total = 0;
      for (let i = 0; i < count; i++) total += view().getUint32(iovs + i * 8 + 4, true);
      view().setUint32(written, total, true);
      return 0;
    },
    fd_read: (_fd: number, _iovs: number, _count: number, read: number) => {
      view().setUint32(read, 0, true);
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
    proc_exit: () => {
      throw new Error("the Lua module called exit");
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
      write: (stream: number, pointer: number, length: number) => {
        const decoder = decoders[stream - 1] ?? decoders[0];
        sink(
          stream,
          (decoder as TextDecoder).decode(memory().subarray(pointer, pointer + length), {
            stream: true,
          }),
        );
      },
      library: (pointer: number, length: number, size: number) => {
        const path = new TextDecoder().decode(memory().subarray(pointer, pointer + length));
        const file = files.get(path);
        if (file === undefined) return 0;
        const { pointer: copy, length: bytes } = put(file);
        view().setUint32(size, bytes, true);
        return copy;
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
    run(prelude, code, write, library = new Map()) {
      const p = put(prelude);
      const c = put(code);
      sink = write;
      files = library;
      try {
        const status = e.pg_run(p.pointer, p.length, c.pointer, c.length);
        // What a decoder still holds is an incomplete character at the end.
        for (const [i, decoder] of decoders.entries()) {
          const rest = decoder.decode();
          if (rest) write(i + 1, rest);
        }
        return { status, text: text() };
      } finally {
        sink = () => {};
        e.free(p.pointer);
        e.free(c.pointer);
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
 * Loads the module from its bytes. A call that throws (a trap, or the host's
 * own stack overflow in deep C recursion) leaves the instance's stack pointer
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
    run: (...given) => guarded((i) => i.run(...given)),
    list: (code) => guarded((i) => i.list(code)),
  };
}
