/**
 * Z3's WebAssembly module (z3.wasm, playground.cpp) behind a few calls: open a context, give it
 * text, ask what it knows. The module is standalone (no Emscripten glue): its imports are
 * `playground.write`, what Z3 prints, and the few WASI functions its C library reaches: a clock,
 * its C streams, and an empty environment. Both workers bundle this file.
 */

/** One of Z3's own errors or notes, at a line (from 1) and a column of the text it was given. */
export interface Message {
  /** 1 an error, 2 a warning. */
  severity: 1 | 2;
  text: string;
  /** Z3's line and column, as Z3 counts them (`placeOf` in messages.ts); absent for a warning without one. */
  place?: { line: number; column: number };
}

export interface Answer {
  /** What Z3 printed. */
  text: string;
  messages: Message[];
}

/** A declaration in force: a function with its sorts, or a sort with its arity. */
export type Declared =
  | { kind: "function"; name: string; domain: string; range: string }
  | { kind: "sort"; name: string; arity: number };

/** A name the logic in force gives: a command with Z3's own help, a function or a sort. */
export interface Builtin {
  kind: "command" | "function" | "sort";
  name: string;
  usage: string;
  description: string;
}

export type Result = "unsat" | "sat" | "unknown" | "none";

/** One command context; valid until the next `open`. */
export interface Context {
  /** Runs the commands in `text`, each for at most `limit` ms. */
  evaluate(text: string, limit: number): Answer;
  /** The result of the last check-sat. */
  result(): Result;
  /** Why the last check-sat gave `unknown`, in Z3's words. */
  reason(): string;
  /** Whether the options set so far let a script ask for this. */
  enabled(what: "core" | "assumptions" | "proof"): boolean;
  declared(name: string): Declared[];
  builtins(): Builtin[];
}

export interface Engine {
  /** Z3's version. */
  version: string;
  /** A fresh context; one that only checks solves nothing. */
  open(purpose: "check" | "run"): Context;
}

/** Z3 ended: out of memory, or its stack or the browser's is full. The context is gone. */
export class Ended extends Error {}

interface Exports {
  memory: WebAssembly.Memory;
  _initialize(): void;
  malloc(size: number): number;
  free(pointer: number): void;
  pg_version(): number;
  pg_text(): number;
  pg_text_len(): number;
  pg_open(check: number): void;
  pg_eval(text: number, length: number, limit: number): number;
  pg_result(): number;
  pg_reason(): void;
  pg_enabled(what: number): number;
  pg_symbol(name: number, length: number): void;
  pg_names(): void;
}

const ENOSYS = 52;
/** Z3's exit code past its memory bound (its ERR_MEMOUT). */
const OUT_OF_MEMORY = 101;
const RESULTS: Result[] = ["unsat", "sat", "unknown", "none"];
/** A module whose memory has grown past this is not used again: a memory never shrinks. */
const REUSED_BYTES = 256 * 1024 * 1024;

/**
 * The messages in Z3's diagnostic text: `Z3(line, column): ERROR: message` (a message may hold
 * line breaks), `WARNING: message` and, for a command or option Z3 does not have,
 * `; name line: 1 position: 2`.
 */
export function messagesIn(text: string): Message[] {
  const messages: Message[] = [];
  for (const line of text.split("\n")) {
    const error = /^Z3\((\d+), (\d+)\): ERROR: (.*)$/.exec(line);
    const unsupported = /^; (.*) line: (\d+) position: (\d+)$/.exec(line);
    const last = messages.at(-1);
    if (error)
      messages.push({
        severity: 1,
        text: error[3] as string,
        place: { line: Number(error[1]), column: Number(error[2]) },
      });
    else if (unsupported) {
      const what = unsupported[1] as string;
      messages.push({
        severity: 2,
        text: /^ignoring /.test(what) ? what : `unsupported: ${what}`,
        place: { line: Number(unsupported[2]), column: Number(unsupported[3]) },
      });
    } else if (line.startsWith("WARNING: "))
      messages.push({ severity: 2, text: line.slice("WARNING: ".length) });
    else if (last && line.trim() !== "") last.text += `\n${line}`;
  }
  return messages;
}

const records = (text: string): string[][] =>
  text
    .split("\x1e")
    .slice(0, -1)
    .map((r) => r.split("\x1f"));

function instantiate(module: WebAssembly.Module) {
  const encoder = new TextEncoder();
  const decoders = [new TextDecoder(), new TextDecoder()];
  const written = ["", ""];
  let exited: number | undefined;
  let e: Exports | undefined;
  const bytes = () => new Uint8Array((e as Exports).memory.buffer);
  const view = () => new DataView((e as Exports).memory.buffer);
  const take = (stream: number, pointer: number, length: number) => {
    const i = stream === 1 ? 0 : 1;
    written[i] += (decoders[i] as TextDecoder).decode(bytes().subarray(pointer, pointer + length), {
      stream: true,
    });
  };

  const wasi: Record<string, (...args: never[]) => unknown> = {
    // Z3's own C++ streams, which a script reaches by `:regular-output-channel "stdout"`.
    fd_write: (fd: number, vectors: number, count: number, total: number) => {
      let sum = 0;
      for (let i = 0; i < count; i++) {
        const length = view().getUint32(vectors + i * 8 + 4, true);
        take(fd, view().getUint32(vectors + i * 8, true), length);
        sum += length;
      }
      view().setUint32(total, sum, true);
      return 0;
    },
    fd_read: (_fd: number, _vectors: number, _count: number, read: number) => {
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
    // Returns: the module then traps, past every handler of C++ exceptions.
    proc_exit: (code: number) => {
      exited = code;
    },
    clock_time_get: (id: number, _precision: bigint, out: number) => {
      const ms = id === 0 ? Date.now() : performance.now();
      view().setBigUint64(out, BigInt(Math.round(ms * 1e6)), true);
      return 0;
    },
  };
  const imports: Record<string, Record<string, unknown>> = {
    playground: { write: take },
    wasi_snapshot_preview1: wasi,
  };
  for (const { module: name, name: field } of WebAssembly.Module.imports(module)) {
    imports[name] ??= {};
    (imports[name] as Record<string, unknown>)[field] ??=
      field === "emscripten_notify_memory_growth" ? () => {} : () => -ENOSYS;
  }
  e = new WebAssembly.Instance(module, imports as WebAssembly.Imports)
    .exports as unknown as Exports;
  const z3 = e;
  z3._initialize();

  const withText = <T>(text: string, call: (pointer: number, length: number) => T): T => {
    const encoded = encoder.encode(text);
    const pointer = z3.malloc(encoded.length + 1);
    bytes().set(encoded, pointer);
    const result = call(pointer, encoded.length);
    z3.free(pointer);
    return result;
  };
  const answer = (): string =>
    new TextDecoder().decode(bytes().subarray(z3.pg_text(), z3.pg_text() + z3.pg_text_len()));
  const version = (() => {
    const start = z3.pg_version();
    return new TextDecoder().decode(bytes().subarray(start, bytes().indexOf(0, start)));
  })();

  return {
    z3,
    version,
    withText,
    answer,
    written: (): [string, string] => {
      for (const [i, decoder] of decoders.entries()) written[i] += decoder.decode();
      const [regular = "", diagnostic = ""] = written.splice(0, 2, "", "");
      return [regular, diagnostic];
    },
    exitCode: () => exited,
  };
}

type Instance = ReturnType<typeof instantiate>;

/** Loads the module from its bytes. */
export async function loadEngine(bytes: BufferSource): Promise<Engine> {
  const module = await WebAssembly.compile(bytes);
  let current: Instance | undefined = instantiate(module);

  function guarded<T>(instance: Instance, call: () => T): T {
    if (instance !== current) throw new Error("the context is closed");
    try {
      return call();
    } catch (error) {
      // A trap leaves the module in no known state: the next context gets a new one.
      current = undefined;
      const code = instance.exitCode();
      if (code !== undefined)
        throw new Ended(code === OUT_OF_MEMORY ? "out of memory" : `Z3 ended with code ${code}`);
      throw new Ended(
        error instanceof RangeError || /stack|out of bounds/i.test(String(error))
          ? "the terms are nested too deeply"
          : `Z3 failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  return {
    version: current.version,
    open(purpose) {
      if (current && current.z3.memory.buffer.byteLength > REUSED_BYTES) current = undefined;
      current ??= instantiate(module);
      const instance = current;
      const { z3, withText, answer, written } = instance;
      guarded(instance, () => z3.pg_open(purpose === "check" ? 1 : 0));
      written();
      return {
        evaluate: (text, limit) =>
          guarded(instance, () => {
            withText(text, (pointer, length) => z3.pg_eval(pointer, length, limit));
            const [regular, diagnostic] = written();
            return { text: regular, messages: messagesIn(diagnostic) };
          }),
        result: () => guarded(instance, () => RESULTS[z3.pg_result()] ?? "none"),
        reason: () =>
          guarded(instance, () => {
            z3.pg_reason();
            return answer();
          }),
        enabled: (what) =>
          guarded(
            instance,
            () => z3.pg_enabled(["core", "assumptions", "proof"].indexOf(what)) !== 0,
          ),
        declared: (name) =>
          guarded(instance, () => {
            withText(name, (pointer, length) => z3.pg_symbol(pointer, length));
            return records(answer()).map(([kind, own = "", domain = "", range = ""]) =>
              kind === "sort"
                ? { kind: "sort", name: own, arity: Number(domain) }
                : { kind: "function", name: own, domain, range },
            );
          }),
        builtins: () =>
          guarded(instance, () => {
            z3.pg_names();
            return records(answer()).map(([kind, name = "", usage = "", description = ""]) => ({
              kind: kind === "command" ? "command" : kind === "builtin" ? "function" : "sort",
              name,
              usage,
              description,
            }));
          }),
      };
    },
  };
}
