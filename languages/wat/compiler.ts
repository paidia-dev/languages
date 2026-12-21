/**
 * wasm-tools in WebAssembly (compiler/src/lib.rs), as both workers use it. A
 * worker's file is wasm-bindgen's glue (`--target no-modules`, which defines
 * the global `wasm_bindgen`) followed by the worker's code (build.ts joins
 * them), one classic script.
 */
import type { Range } from "@paidia/protocol";

export interface Problem {
  range: Range;
  message: string;
}

/** The types of a function, in the text format: `i32`, `(ref null func)`. */
export interface Signature {
  params: string[];
  results: string[];
}

type ExternalKind = "func" | "table" | "memory" | "global" | "tag";

export interface Import {
  module: string;
  name: string;
  kind: ExternalKind;
  signature?: Signature;
  range: Range;
}

export interface Export {
  name: string;
  kind: ExternalKind;
  signature?: Signature;
  /** The type of a global's value. */
  global?: string;
}

export interface ModuleInfo {
  imports: Import[];
  exports: Export[];
  /** Every function by its index, the imported ones first. */
  functions: { name?: string; range: Range }[];
  /** Each instruction's offset in the binary, and its place in the text, in order. */
  code: [number, Range][];
}

export interface Listing {
  text: string;
  mappings: { from: Range; to: Range }[];
}

interface Bindings {
  initialise_panic_hook(): void;
  analyse(source: string): string;
  binary(): Uint8Array;
  list(source: string): string;
}

declare const wasm_bindgen: ((init: { module_or_path: Promise<Response> }) => Promise<unknown>) &
  Bindings;

export interface Compiler {
  /** What is wrong with the text, or what the module holds. */
  analyse(source: string): { diagnostics: Problem[]; module?: ModuleInfo };
  /** The binary of the text `analyse` just found valid. */
  binary(): Uint8Array;
  /** The binary, listed. */
  list(source: string): { diagnostics: Problem[]; listing?: Listing };
}

export async function loadCompiler(): Promise<Compiler> {
  await wasm_bindgen({ module_or_path: fetch("wat_playground_bg.wasm") });
  wasm_bindgen.initialise_panic_hook();
  return {
    analyse: (source) => JSON.parse(wasm_bindgen.analyse(source)),
    binary: () => wasm_bindgen.binary(),
    list: (source) => JSON.parse(wasm_bindgen.list(source)),
  };
}
