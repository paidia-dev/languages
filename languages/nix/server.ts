/**
 * nil, the language server (server/src/lib.rs), and nixfmt, the formatter (formatter/Main.hs), both
 * WebAssembly modules of WASI. They read and write no file and no stream.
 */
import { WASI } from "@bjorn3/browser_wasi_shim";

async function load(path: string): Promise<Record<string, unknown>> {
  const wasi = new WASI([], [], [], { debug: false });
  const bytes = await (await fetch(path)).arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, {
    wasi_snapshot_preview1: wasi.wasiImport as WebAssembly.ModuleImports,
  });
  wasi.initialize(instance as Parameters<WASI["initialize"]>[0]);
  return instance.exports;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Asks nil: `method` is one of LSP's requests, or one of the two server/src/lib.rs adds. */
export type Ask = <T>(method: string, params: unknown) => T;

export async function loadNil(): Promise<Ask> {
  const nil = (await load("nil.wasm")) as {
    memory: WebAssembly.Memory;
    reserve(length: number): number;
    answer(): number;
    length(): number;
  };
  return <T>(method: string, params: unknown): T => {
    const message = encoder.encode(JSON.stringify({ method, params }));
    // First the room: the memory may grow for it, and its buffer then is another.
    const room = nil.reserve(message.length);
    new Uint8Array(nil.memory.buffer).set(message, room);
    const at = nil.answer();
    const text = decoder.decode(new Uint8Array(nil.memory.buffer, at, nil.length()));
    const answer = JSON.parse(text) as { result: T } | { error: string };
    if ("error" in answer) throw new Error(answer.error);
    return answer.result;
  };
}

/** Formats a document as `nixfmt` does; undefined where it refuses, for a document with an error. */
export type Format = (text: string) => string | undefined;

export async function loadNixfmt(): Promise<Format> {
  const nixfmt = (await load("nixfmt.wasm")) as {
    memory: WebAssembly.Memory;
    hs_init(argc: number, argv: number): void;
    reserve(length: number): number;
    format(at: number, length: number): number;
    release(at: number): void;
  };
  nixfmt.hs_init(0, 0);
  return (text) => {
    const source = encoder.encode(text);
    const place = nixfmt.reserve(source.length);
    new Uint8Array(nixfmt.memory.buffer).set(source, place);
    const at = nixfmt.format(place, source.length);
    const answer = new DataView(nixfmt.memory.buffer, at);
    const formatted = decoder.decode(
      new Uint8Array(nixfmt.memory.buffer, at + 5, answer.getUint32(0, true)),
    );
    const done = answer.getUint8(4) === 1;
    nixfmt.release(at);
    return done ? formatted : undefined;
  };
}
