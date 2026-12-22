/**
 * Runs LLVM's tools, one WebAssembly program (`llvm.wasm`), over a file system in memory: each
 * command is an instance of its own, and its files stay for the next one.
 */
import { Files, STACK_FULL, Wasi } from "./wasi.ts";

/** What a run of clang or lld came to. */
export interface Ran {
  ok: boolean;
  stdout: string;
  stderr: string;
  /** What ended it if it did not end by itself. */
  stopped?: string;
}

/** Where a full stack has ended clang. */
export const NESTED = "nested too deeply for clang in this browser";

/** Why clang or clangd ended in a trap, or by an error of the browser's. */
export function whyStopped(error: unknown): string {
  // Its own stack lies below everything else: one that is full leaves the memory.
  const deep = STACK_FULL.test(String(error)) || /out of bounds/i.test(String(error));
  return deep ? `the code is ${NESTED}` : `clang stopped: ${error}`;
}

const decode = (chunks: Uint8Array[]) => {
  const decoder = new TextDecoder();
  return chunks.map((c) => decoder.decode(c, { stream: true })).join("") + decoder.decode();
};

export class Commands {
  protected readonly files = new Files();
  readonly #module: WebAssembly.Module;
  /** The task that has the files. */
  #last: Promise<unknown> = Promise.resolve();

  constructor(module: WebAssembly.Module) {
    this.#module = module;
    // clang's driver wants a directory for temporary files, though it writes none here.
    this.files.root.entries.set("tmp", this.files.directory());
  }

  /**
   * Runs `task` once the ones before it are done: all of them use the same files. Not if the host
   * has cancelled it by then: two playgrounds of a page share the worker, and the other one waits.
   */
  exclusive<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const done = this.#last.then(() => {
      signal?.throwIfAborted();
      return task();
    });
    this.#last = done.catch(() => {});
    return done;
  }

  /** A file that a command wrote. */
  output(path: string): Uint8Array | undefined {
    return this.files.read(path);
  }

  /** One command, to its end. */
  protected async run(args: string[]): Promise<Ran> {
    const written: Record<1 | 2, Uint8Array[]> = { 1: [], 2: [] };
    const wasi = new Wasi({
      files: this.files,
      args,
      write: (stream, bytes) => written[stream].push(bytes.slice()),
    });
    const instance = await WebAssembly.instantiate(this.#module, {
      wasi_snapshot_preview1: wasi.imports as WebAssembly.ModuleImports,
    });
    const ended = wasi.run(instance);
    const [stdout, stderr] = [decode(written[1]), decode(written[2])];
    if ("status" in ended) return { ok: ended.status === 0, stdout, stderr };
    const stopped = whyStopped(ended.error);
    return { ok: false, stdout, stderr: `${stderr}error: ${stopped}\n`, stopped };
  }
}
