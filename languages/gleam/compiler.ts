/**
 * Gleam's compiler in WebAssembly (compiler/src/lib.rs), as both workers use
 * it. Each worker file is wasm-bindgen's glue (`--target no-modules`, which
 * defines the global `wasm_bindgen`) followed by that worker's code (build.ts
 * joins them), one classic script.
 *
 * Starting means loading the module and analysing the standard library's
 * sources once; after that a program is analysed against its interfaces.
 */
import type { Position, Range } from "@code-playgrounds/protocol";

export interface Problem {
  range: Range;
  severity: 1 | 2;
  message: string;
}

export interface Analysis {
  ok: boolean;
  diagnostics: Problem[];
  code?: string;
}

export type Target = "check" | "javascript" | "erlang";

interface Bindings {
  initialise_panic_hook(): void;
  load_stdlib(sources: string, codegen: boolean): string;
  analyse(source: string, target: Target): string;
  hover(line: number, character: number): string;
  completion(line: number, character: number): string;
}

declare const wasm_bindgen: ((init: { module_or_path: Promise<Response> }) => Promise<unknown>) &
  Bindings;

export interface CompletionEntry {
  label: string;
  kind: number;
  detail?: string;
  documentation?: string;
}

export interface Compiler {
  analyse(source: string, target: Target): Analysis;
  /** Markdown for the position in the last program analysed, or null. */
  hover(source: string, position: Position): string | null;
  completion(source: string, position: Position): CompletionEntry[];
}

async function load(): Promise<Compiler> {
  const [, sources] = await Promise.all([
    wasm_bindgen({ module_or_path: fetch("gleam_playground_bg.wasm") }),
    fetch("stdlib.json").then((r) => r.text()),
  ]);
  wasm_bindgen.initialise_panic_hook();
  wasm_bindgen.load_stdlib(sources, false);

  // The hover and the completion answer for the last program analysed.
  let last: string | undefined;
  const analysed = (source: string) => {
    if (last !== source) {
      wasm_bindgen.analyse(source, "check");
      last = source;
    }
  };
  return {
    analyse: (source, target) => {
      last = undefined;
      const analysis = JSON.parse(wasm_bindgen.analyse(source, target)) as Analysis;
      last = source;
      return analysis;
    },
    hover: (source, { line, character }) => {
      analysed(source);
      const answer = wasm_bindgen.hover(line, character);
      return answer === "" ? null : (JSON.parse(answer) as { markdown: string }).markdown;
    },
    completion: (source, { line, character }) => {
      analysed(source);
      return JSON.parse(wasm_bindgen.completion(line, character)) as CompletionEntry[];
    },
  };
}

/**
 * The compiler. A panic in WebAssembly is a trap that leaves the compiler's state
 * half-way: after the call that failed, `use` loads the library again, which
 * resets that state (wasm-bindgen's glue keeps one instance, so this is not a
 * new one), and rethrows.
 */
export async function createCompiler(): Promise<{ use<T>(f: (c: Compiler) => T): Promise<T> }> {
  let compiler = await load();
  return {
    use: async (f) => {
      try {
        return f(compiler);
      } catch (error) {
        compiler = await load();
        throw error;
      }
    },
  };
}
