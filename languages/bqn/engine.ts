/**
 * CBQN in WebAssembly (modules/languages/_bqn/cbqn.nix: `cbqn.js`, Emscripten's loader, and
 * `cbqn.wasm`), as both workers use it. The module is compiled once per worker; an instance
 * starts in milliseconds, and each run gets a fresh one, so nothing of a run is left for the next.
 */
import { type Place, places } from "./places.ts";

/** Emscripten's module, as much of it as is used. */
interface Module {
  HEAPU8: Uint8Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
  _cbqn_runFile(
    src: number,
    length: bigint,
    name: number,
    args: number,
    argc: number,
    show: boolean,
  ): number;
  _cbqn_checkFile(src: number, length: bigint, name: number): number;
  _cbqn_explainText(src: number, length: bigint, names: number, count: number): number;
  /** Prints the places of the calls that are running. */
  _vm_pstLive(): void;
  FS: {
    getStream(descriptor: number): { stream_ops: { write: Write } };
    unlink(path: string): void;
    chmod(path: string, mode: number): void;
  };
}

/** What the module's file system calls for each write to a file. */
type Write = (stream: unknown, buffer: Int8Array, offset: number, length: number) => number;

type Factory = (options: Record<string, unknown>) => Promise<Module>;

/** What the file is called in an error's places, and in `•name`. */
export const FILE = "main.bqn";

/** An error as CBQN prints it, and the places it names, the innermost first. */
export interface Failure {
  message: string;
  report: string;
  places: Place[];
}

export interface Outcome {
  /** The last line's value, formatted; none after an error or `•Exit`, or if it is not asked for. */
  value?: string;
  failure?: Failure;
  /** The status given to `•Exit`. */
  exit?: number;
}

export interface Engine {
  /**
   * Runs the text as `bqn main.bqn argv…` does. `write` gets each write as it is made, but for
   * CBQN's report of an error, which is the failure's. Only with `show` is the last line's value formatted, which can take long, and which some have no form for.
   */
  run(
    text: string,
    given: { argv: string[]; stdin: string; atEnd?(): void; show: boolean },
    write: (stream: "stdout" | "stderr", text: string) => void,
  ): Promise<Outcome>;
  /** Compiles the text and runs nothing of it. */
  check(text: string): Promise<Failure | undefined>;
  /** CBQN's `)explain`: a drawing of how the text is parsed. `names` are the defined ones. */
  explain(text: string, names: string[]): Promise<{ drawing: string } | { failure: Failure }>;
}

const encoder = new TextEncoder();
const ERROR = "Error: ";

export async function loadEngine(): Promise<Engine> {
  const scope = globalThis as unknown as Record<string, unknown> & {
    importScripts(path: string): void;
  };
  scope.importScripts("cbqn.js");
  const factory = scope["createCBQN"] as Factory;
  const module = await WebAssembly.compileStreaming(fetch("cbqn.wasm"));

  /** What the instance writes and reads. */
  interface Streams {
    input: Uint8Array;
    write(stream: 1 | 2, text: string): void;
    /** Hears of a read that finds the input at its end. */
    atEnd?(): void;
  }
  const start = async (streams: Streams): Promise<Module> => {
    let read = 0;
    const cbqn = await new Promise<Module>((resolve, reject) => {
      factory({
        instantiateWasm: (
          imports: WebAssembly.Imports,
          success: (i: WebAssembly.Instance) => void,
        ) => {
          // The loader does not hear of a failure, for instance for want of memory.
          WebAssembly.instantiate(module, imports).then(success).catch(reject);
          return {};
        },
        stdin: () => {
          if (read === streams.input.length) streams.atEnd?.();
          return streams.input[read++] ?? null;
        },
        // No terminals, and two devices whose writes come here whole (below).
        stdout: () => {},
        stderr: () => {},
      }).then(resolve, reject);
    });
    for (const descriptor of [1, 2] as const) {
      const decoder = new TextDecoder();
      const write: Write = (_, buffer, offset, length) => {
        const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset + offset, length);
        const text = decoder.decode(bytes, { stream: true });
        if (text !== "") streams.write(descriptor, text);
        return length;
      };
      // The device's own operations, so also of a program that opens `/dev/stdout`.
      cbqn.FS.getStream(descriptor).stream_ops.write = write;
    }
    // Emscripten's terminals are the browser's console. A program that opens one gets CBQN's error,
    // and cannot make a file in its place.
    for (const name of ["tty", "tty1"]) cbqn.FS.unlink(`/dev/${name}`);
    cbqn.FS.chmod("/dev", 0o555);
    return cbqn;
  };

  /** Copies strings into the module, each ended by a 0 byte. */
  const put = (cbqn: Module, ...texts: string[]) => {
    const bytes = encoder.encode(texts.map((t) => `${t}\0`).join(""));
    const pointer = cbqn._malloc(bytes.length + 1);
    cbqn.HEAPU8.set(bytes, pointer);
    return { pointer, length: BigInt(bytes.length - 1), free: () => cbqn._free(pointer) };
  };
  /** Copies a text out of the module and frees it. */
  const take = (cbqn: Module, pointer: number) => {
    const text = new TextDecoder().decode(
      cbqn.HEAPU8.slice(pointer, cbqn.HEAPU8.indexOf(0, pointer)),
    );
    cbqn._free(pointer);
    return text;
  };

  // The editor's instance, which runs nothing: kept while it answers.
  let errors = "";
  const quiet: Streams = {
    input: new Uint8Array(),
    write: (stream, text) => {
      if (stream === 2) errors += text;
    },
  };
  let kept: Promise<Module> | undefined;
  const living = async (): Promise<Module> => {
    for (;;) {
      kept ??= start(quiet);
      const current = kept;
      try {
        const cbqn = await current;
        // Another request may have ended it in the meantime.
        if (current === kept) return cbqn;
      } catch (error) {
        if (current === kept) kept = undefined;
        throw error;
      }
    }
  };
  const ask = async <T>(
    call: (cbqn: Module) => T,
  ): Promise<{ answer: T } | { failure: Failure }> => {
    const cbqn = await living();
    errors = "";
    try {
      const answer = call(cbqn);
      return errors === "" ? { answer } : { failure: failure(errors) };
    } catch (error) {
      // The browser's own stack ran out, which leaves the instance in an unknown state.
      kept = undefined;
      return { failure: failure(crashed(error)) };
    }
  };

  return {
    async run(text, { argv, stdin, atEnd, show }, write) {
      // CBQN's report of an error is the last that it writes, and starts with `ERROR` as a write of
      // its own (entries.patch). The program may write the same: then all of stderr from there on
      // waits until its next write to stdout or the end, and an endless loop never shows it.
      let report: string | undefined;
      const pass = () => {
        if (report !== undefined) write("stderr", report);
        report = undefined;
      };
      const cbqn = await start({
        input: encoder.encode(stdin),
        ...(atEnd ? { atEnd } : {}),
        write(stream, written) {
          const starts = stream === 2 && written === ERROR;
          if (stream === 2 && report !== undefined && !starts) report += written;
          else {
            pass();
            if (starts) report = written;
            else write(stream === 1 ? "stdout" : "stderr", written);
          }
        },
      });
      const source = put(cbqn, text);
      const name = put(cbqn, FILE);
      const args = put(cbqn, ...argv);
      try {
        const value = cbqn._cbqn_runFile(
          source.pointer,
          source.length,
          name.pointer,
          args.pointer,
          argv.length,
          show,
        );
        if (value === 0) return { failure: failure(report ?? "") };
        pass();
        return show ? { value: take(cbqn, value) } : {};
      } catch (error) {
        pass();
        const { name: kind, status } = error as { name?: string; status?: number };
        if (kind === "ExitStatus") return { exit: status ?? 0 };
        // Its places are still in the module's memory.
        report = `${crashed(error)}\n`;
        try {
          cbqn._vm_pstLive();
        } catch {
          // Then the message stands alone.
        }
        return { failure: failure(report) };
      }
    },

    async check(text) {
      const result = await ask((cbqn) => {
        const source = put(cbqn, text);
        const name = put(cbqn, FILE);
        cbqn._cbqn_checkFile(source.pointer, source.length, name.pointer);
        source.free();
        name.free();
      });
      return "failure" in result ? result.failure : undefined;
    },

    async explain(text, names) {
      const result = await ask((cbqn) => {
        const source = put(cbqn, text);
        const list = put(cbqn, ...names);
        const drawing = cbqn._cbqn_explainText(
          source.pointer,
          source.length,
          list.pointer,
          names.length,
        );
        source.free();
        list.free();
        return drawing === 0 ? "" : take(cbqn, drawing);
      });
      return "failure" in result ? result : { drawing: result.answer };
    },
  };
}

/** CBQN's words for what the browser threw: its stack ran out before CBQN's own limit did. */
function crashed(error: unknown): string {
  // Firefox's own error for it is an InternalError.
  const overflow = error instanceof RangeError || /too much recursion/.test(String(error));
  return `${ERROR}${overflow ? "Stack overflow" : String(error)}`;
}

function failure(report: string): Failure {
  const at = report.search(/^(?:at |\S+:\d+:$)/m);
  return {
    message: (at < 0 ? report : report.slice(0, at)).replace(/^Error: /, "").trim(),
    report,
    places: places(report, FILE),
  };
}
