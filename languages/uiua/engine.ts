/**
 * Uiua's interpreter in WebAssembly (engine/, a crate on the `uiua` crate), as both workers use
 * it. The worker file starts with wasm-bindgen's glue as a function, `makeGlue` (build.ts), so
 * that a worker can start a new instance: a panic or a stack overflow leaves the old one in an
 * unknown state.
 */
import type { CompletionItem, Diagnostic } from "@paidia/worker";
import type { Range } from "@paidia/protocol";

/** What a run left (engine/src/run.rs). */
export interface Outcome {
  ok: boolean;
  /** The values on the stack, in the order the program's lines left them. */
  values: { text?: string; svg?: string }[];
  /** The error with its place and trace, as Uiua prints it. */
  report: string | null;
  diagnostics: Diagnostic[];
}

interface Editor {
  diagnostics(): string;
  hover(line: number, character: number): string | undefined;
  completion(line: number, character: number): string;
  definition(line: number, character: number): string | undefined;
  free(): void;
}

interface Bindings {
  initSync(init: { module: WebAssembly.Module }): unknown;
  version(): string;
  Editor: new (text: string) => Editor;
  format(text: string): string | undefined;
  run(
    text: string,
    argv: string[],
    stdin: string,
    write: (stream: number, text: string) => void,
  ): string;
}

declare const makeGlue: () => Bindings;

/** A document compiled for the editor; `free` it when its text changes. */
export interface Analysis {
  diagnostics(): Diagnostic[];
  hover(line: number, character: number): string | null;
  completion(line: number, character: number): CompletionItem[];
  definition(line: number, character: number): Range | null;
}

export interface Engine {
  version: string;
  analyse(text: string): Analysis;
  /** The text as Uiua's formatter writes it; `null` if it does not parse. */
  format(text: string): string | null;
  run(
    text: string,
    argv: string[],
    stdin: string,
    write: (stream: number, text: string) => void,
  ): Outcome;
}

export async function loadEngine(): Promise<Engine> {
  const module = await WebAssembly.compileStreaming(fetch("uiua_playground_bg.wasm"));
  const start = (): Bindings => {
    const bindings = makeGlue();
    bindings.initSync({ module });
    return bindings;
  };
  let bindings = start();
  /** Calls the instance; a call that throws has spent it, and the next gets a new one. */
  const guarded = <T>(call: (b: Bindings) => T): T => {
    try {
      return call(bindings);
    } catch (error) {
      bindings = start();
      throw error;
    }
  };
  return {
    version: bindings.version(),
    analyse(text) {
      const editor = guarded((b) => new b.Editor(text));
      return {
        diagnostics: () => JSON.parse(guarded(() => editor.diagnostics())) as Diagnostic[],
        hover: (line, character) => guarded(() => editor.hover(line, character)) ?? null,
        completion: (line, character) =>
          JSON.parse(guarded(() => editor.completion(line, character))) as CompletionItem[],
        definition: (line, character) => {
          const range = guarded(() => editor.definition(line, character));
          return range === undefined ? null : (JSON.parse(range) as Range);
        },
      };
    },
    format: (text) => guarded((b) => b.format(text)) ?? null,
    run: (text, argv, stdin, write) =>
      JSON.parse(guarded((b) => b.run(text, argv, stdin, write))) as Outcome,
  };
}
