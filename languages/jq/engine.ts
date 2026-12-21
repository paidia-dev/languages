/**
 * jq's WebAssembly module (`jq.wasm`, playground.c) behind two calls: run the
 * `jq` command with its arguments and its input, and compile a filter for the
 * messages. The module is standalone (no Emscripten glue): these are the few
 * WASI functions jq reaches. It has no files, no environment and no terminal.
 * Both workers of the package bundle this file.
 */

interface Exports {
  memory: WebAssembly.Memory;
  _initialize(): void;
  malloc(size: number): number;
  free(pointer: number): void;
  pg_run(argc: number, argv: number): number;
  pg_check(filter: number): void;
  pg_text(): number;
  pg_length(): number;
}

/** WASI's error numbers. */
const BAD_FILE = 8;
const NOT_SUPPORTED = 52;
const REGULAR_FILE = 4;

/** jq's exit status for an error while a filter runs. */
const FAILED = 5;

/** How jq's `exit` reaches the call that started it. */
class Exit extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`exit ${status}`);
    this.status = status;
  }
}

interface Host {
  stdin: Uint8Array;
  write(stream: number, bytes: Uint8Array): void;
}

function instantiate(module: WebAssembly.Module, host: Host): Exports {
  let exports: Exports | undefined;
  const buffer = () => (exports as Exports).memory.buffer;
  const view = () => new DataView(buffer());
  let read = 0;

  /** The buffers of a WASI `iovec` array. */
  const vectors = (at: number, count: number) =>
    Array.from({ length: count }, (_, i) => {
      const v = view();
      return new Uint8Array(
        buffer(),
        v.getUint32(at + i * 8, true),
        v.getUint32(at + i * 8 + 4, true),
      );
    });

  const wasi = {
    fd_write: (fd: number, at: number, count: number, written: number) => {
      if (fd !== 1 && fd !== 2) return BAD_FILE;
      let total = 0;
      for (const bytes of vectors(at, count)) {
        host.write(fd, bytes);
        total += bytes.length;
      }
      view().setUint32(written, total, true);
      return 0;
    },
    fd_read: (fd: number, at: number, count: number, out: number) => {
      if (fd !== 0) return BAD_FILE;
      let total = 0;
      for (const bytes of vectors(at, count)) {
        const part = host.stdin.subarray(read, read + bytes.length);
        bytes.set(part);
        read += part.length;
        total += part.length;
      }
      view().setUint32(out, total, true);
      return 0;
    },
    fd_fdstat_get: (fd: number, out: number) => {
      if (fd > 2) return BAD_FILE;
      // No terminal, so that jq colours by `-C` alone.
      new Uint8Array(buffer(), out, 24).fill(0);
      view().setUint8(out, REGULAR_FILE);
      return 0;
    },
    random_get: (at: number, length: number) => {
      crypto.getRandomValues(new Uint8Array(buffer(), at, length));
      return 0;
    },
    fd_close: () => 0,
    environ_sizes_get: (count: number, size: number) => {
      view().setUint32(count, 0, true);
      view().setUint32(size, 0, true);
      return 0;
    },
    environ_get: () => 0,
    clock_time_get: (_clock: number, _precision: bigint, out: number) => {
      view().setBigUint64(out, BigInt(Date.now()) * 1_000_000n, true);
      return 0;
    },
    proc_exit: (status: number) => {
      throw new Exit(status);
    },
  };
  const imports: Record<string, Record<string, unknown>> = {
    env: { emscripten_notify_memory_growth: () => {} },
    wasi_snapshot_preview1: wasi,
  };
  for (const { module: from, name } of WebAssembly.Module.imports(module)) {
    imports[from] ??= {};
    const table = imports[from] as Record<string, unknown>;
    table[name] ??= () => (from === "env" ? -NOT_SUPPORTED : NOT_SUPPORTED);
  }
  exports = new WebAssembly.Instance(module, imports as WebAssembly.Imports)
    .exports as unknown as Exports;
  exports._initialize();
  return exports;
}

/** Copies `text` into the module's memory as a C string. */
function put(jq: Exports, text: string): number {
  // A NUL would end the string there: jq then says what it thinks of the character.
  const bytes = new TextEncoder().encode(text.replaceAll("\0", "\ufffd"));
  const pointer = jq.malloc(bytes.length + 1);
  const memory = new Uint8Array(jq.memory.buffer, pointer, bytes.length + 1);
  memory.set(bytes);
  memory[bytes.length] = 0;
  return pointer;
}

/** What went wrong outside jq, which has no words of its own for it. Only `abort` follows its own. */
const failure = (error: unknown): string =>
  error instanceof RangeError ||
  /recursion|call stack|out of bounds/i.test(error instanceof Error ? error.message : "")
    ? "jq: error: the filter or its data is nested too deeply"
    : `jq: error: ${error instanceof Error ? error.message : String(error)}`;

/** The messages of a filter that does not compile, as jq words them. */
const messages = (jq: Exports): string[] =>
  new TextDecoder()
    .decode(new Uint8Array(jq.memory.buffer, jq.pg_text(), jq.pg_length()))
    .split("\0")
    .slice(0, -1);

/**
 * Runs `jq` with `args` on a fresh instance; `write(1 | 2, text)` receives
 * what it prints. Returns its exit status, and the filter's messages, which
 * are not printed, if it does not compile.
 */
export function run(
  module: WebAssembly.Module,
  args: string[],
  stdin: string,
  write: (stream: number, text: string) => void,
): { status: number; messages: string[] } {
  let stream = 1;
  let decoder = new TextDecoder();
  const say = (text: string) => {
    if (text) write(stream, text);
  };
  const switchTo = (next: number) => {
    // What is left of a character that was not finished.
    say(decoder.decode());
    decoder = new TextDecoder();
    stream = next;
  };
  const jq = instantiate(module, {
    stdin: new TextEncoder().encode(stdin),
    write: (to, bytes) => {
      if (to !== stream) switchTo(to);
      say(decoder.decode(bytes, { stream: true }));
    },
  });
  const pointers = ["jq", ...args].map((arg) => put(jq, arg));
  const argv = jq.malloc((pointers.length + 1) * 4);
  const view = new DataView(jq.memory.buffer);
  [...pointers, 0].forEach((pointer, i) => {
    view.setUint32(argv + i * 4, pointer, true);
  });
  let status = 0;
  try {
    status = jq.pg_run(pointers.length, argv);
  } catch (error) {
    if (error instanceof Exit) status = error.status;
    else {
      const aborted = stream === 2 && /unreachable/.test(String(error));
      switchTo(2);
      if (!aborted) say(`${failure(error)}\n`);
      status = FAILED;
    }
  }
  switchTo(1);
  return { status, messages: messages(jq) };
}

/** Compiles filters, on one instance for all of them; a filter's messages, as jq words them. */
export function checker(module: WebAssembly.Module): (filter: string) => string[] {
  const start = () => instantiate(module, { stdin: new Uint8Array(), write: () => {} });
  let jq = start();
  return (filter) => {
    try {
      const pointer = put(jq, filter);
      jq.pg_check(pointer);
      jq.free(pointer);
      return messages(jq);
    } catch (error) {
      // A trap leaves the instance in an unknown state.
      jq = start();
      return [failure(error)];
    }
  };
}
