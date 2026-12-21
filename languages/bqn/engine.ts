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
  _cbqn_runFile(src: number, length: bigint, name: number, args: number, argc: number): number;
  _cbqn_checkFile(src: number, length: bigint, name: number): number;
  _cbqn_explainText(src: number, length: bigint, names: number, count: number): number;
  /** Prints the places of the calls that are running. */
  _vm_pstLive(): void;
}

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
  /** The last line's value, formatted; none after an error or `•Exit`. */
  value?: string;
  failure?: Failure;
  /** The status given to `•Exit`. */
  exit?: number;
}

export interface Engine {
  /** Runs the text as `bqn main.bqn argv…` does. `write` gets the output as it is written. */
  run(
    text: string,
    argv: string[],
    stdin: string,
    write: (stream: "stdout" | "stderr", text: string) => void,
  ): Promise<Outcome>;
  /** Compiles the text and runs nothing of it. */
  check(text: string): Promise<Failure | undefined>;
  /** CBQN's `)explain`: a drawing of how the text is parsed. `names` are the defined ones. */
  explain(text: string, names: string[]): Promise<{ drawing: string } | { failure: Failure }>;
}

const encoder = new TextEncoder();

export async function loadEngine(): Promise<Engine> {
  const scope = globalThis as unknown as Record<string, unknown> & {
    importScripts(path: string): void;
  };
  // A Node.js world has no location, from which Emscripten reads the worker's directory.
  scope["location"] ??= new URL("https://cbqn.invalid/");
  scope.importScripts("cbqn.js");
  const factory = scope["createCBQN"] as Factory;
  const module = await WebAssembly.compileStreaming(fetch("cbqn.wasm"));

  /** What the instance writes and reads. */
  interface Streams {
    input: Uint8Array;
    write(stream: 1 | 2, byte: number): void;
  }
  const start = async (streams: { current: Streams }) => {
    let read = 0;
    return factory({
      instantiateWasm: (
        imports: WebAssembly.Imports,
        success: (i: WebAssembly.Instance) => void,
      ) => {
        void WebAssembly.instantiate(module, imports).then((instance) => success(instance));
        return {};
      },
      stdin: () => streams.current.input[read++] ?? null,
      stdout: (byte: number) => streams.current.write(1, byte),
      stderr: (byte: number) => streams.current.write(2, byte),
    });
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

  const NOTHING = new Uint8Array();
  // The editor's instance, which runs nothing: kept while it answers.
  let errors: number[] = [];
  const quiet = {
    current: {
      input: NOTHING,
      write: (stream: 1 | 2, byte: number) => {
        if (stream === 2) errors.push(byte);
      },
    },
  };
  let kept: Promise<Module> | undefined;
  const ask = async <T>(
    call: (cbqn: Module) => T,
  ): Promise<{ answer: T } | { failure: Failure }> => {
    kept ??= start(quiet);
    const cbqn = await kept;
    errors = [];
    try {
      const answer = call(cbqn);
      return errors.length === 0
        ? { answer }
        : { failure: failure(new TextDecoder().decode(new Uint8Array(errors))) };
    } catch (error) {
      // The browser's own stack ran out, which leaves the instance in an unknown state.
      kept = undefined;
      return { failure: failure(crashed(error)) };
    }
  };

  return {
    async run(text, argv, stdin, write) {
      const decoders = { 1: new TextDecoder(), 2: new TextDecoder() };
      let pending: number[] = [];
      let of: 1 | 2 = 1;
      let report = "";
      const flush = () => {
        const written = decoders[of].decode(new Uint8Array(pending), { stream: true });
        pending = [];
        if (written === "") return;
        if (of === 2) report += written;
        write(of === 1 ? "stdout" : "stderr", written);
      };
      const cbqn = await start({
        current: {
          input: encoder.encode(stdin),
          write(stream, byte) {
            if (stream !== of) flush();
            of = stream;
            pending.push(byte);
            if (byte === 10 || pending.length >= 65536) flush();
          },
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
        );
        flush();
        return value === 0 ? { failure: failure(report) } : { value: take(cbqn, value) };
      } catch (error) {
        flush();
        const { name: kind, status } = error as { name?: string; status?: number };
        if (kind === "ExitStatus") return { exit: status ?? 0 };
        // Its places are still in the module's memory.
        of = 2;
        pending.push(...encoder.encode(`${crashed(error)}\n`));
        try {
          cbqn._vm_pstLive();
        } catch {
          // Then the message stands alone.
        }
        flush();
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
  return overflow ? "Error: Stack overflow" : `Error: ${String(error)}`;
}

function failure(report: string): Failure {
  const at = report.search(/^(?:at |\S+:\d+:$)/m);
  return {
    message: (at < 0 ? report : report.slice(0, at)).replace(/^Error: /, "").trim(),
    report,
    places: places(report, FILE),
  };
}
