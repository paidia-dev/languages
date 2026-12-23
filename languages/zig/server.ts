/**
 * Zig's language server (ZLS) in the browser: one instance of `zls.wasm` for as long as the worker
 * lives. It reads and answers one message at a time (compiler/zls.zig), over the files that the
 * compiler has.
 */
import { type Files, Wasi } from "../cc/wasi.ts";

export type Json = Record<string, unknown>;

interface Exports {
  memory: WebAssembly.Memory;
  _initialize?(): void;
  createServer(): void;
  /** Makes room for a message of so many bytes, and says where. */
  allocMessage(length: number): number;
  /** Reads that message. */
  call(): void;
  /** What it has written on it. */
  outputMessageCount(): number;
  outputMessagePtr(index: number): number;
  outputMessageLen(index: number): number;
}

export class Server {
  readonly #exports: Exports;
  /** What it wrote to its standard error, for when it ends in a panic. */
  #said = "";

  /** `files` hold the library in `lib` and a site's in `libraries`. */
  constructor(module: WebAssembly.Module, files: Files) {
    for (const name of ["zls", "cache", "libraries"])
      if (!files.find(name)) files.root.entries.set(name, files.directory());
    const wasi = new Wasi({
      files,
      args: ["zls"],
      preopens: [
        [".", "zls"],
        ["/lib", "lib"],
        ["/cache", "cache"],
        ["/libraries", "libraries"],
      ],
      throwsAtExit: true,
      write: (_, bytes) => {
        this.#said = (this.#said + new TextDecoder().decode(bytes)).slice(-2000);
      },
    });
    const instance = new WebAssembly.Instance(module, {
      wasi_snapshot_preview1: wasi.imports as WebAssembly.ModuleImports,
    });
    wasi.attach(instance);
    this.#exports = instance.exports as unknown as Exports;
    this.#exports._initialize?.();
    this.#exports.createServer();
  }

  /** Gives it a message; what it writes on it comes back. */
  send(message: Json): Json[] {
    const { memory, allocMessage, call, ...output } = this.#exports;
    const bytes = new TextEncoder().encode(JSON.stringify(message));
    const at = allocMessage(bytes.length);
    new Uint8Array(memory.buffer, at, bytes.length).set(bytes);
    try {
      call();
    } catch (error) {
      const why = /panic: (.*)/.exec(this.#said)?.[1] ?? String(error);
      throw new Error(`Zig's language server stopped: ${why}`);
    }
    return Array.from({ length: output.outputMessageCount() }, (_, i) =>
      JSON.parse(
        new TextDecoder().decode(
          new Uint8Array(memory.buffer, output.outputMessagePtr(i), output.outputMessageLen(i)),
        ),
      ),
    );
  }
}
