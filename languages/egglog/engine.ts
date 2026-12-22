/**
 * egglog in WebAssembly (engine/, a crate on `egglog-experimental`), as both workers use it. The
 * worker file starts with wasm-bindgen's glue as a function, `makeGlue` (build.ts), so that a
 * worker can start a new instance: a panic or a stack overflow leaves the old one in an unknown
 * state.
 */
import type { Range } from "@paidia/protocol";
import type { Diagnostic } from "@paidia/worker";

/** A name the document declares (engine/src/editor.rs). */
export interface Declared {
  name: string;
  /** `sort`, `constructor`, `function`, `relation`, `ruleset`, `global`, … */
  kind: string;
  /** Its type, where egglog gives it one. */
  signature: string | null;
  /** The form that declares it. */
  form: string;
  range: Range;
}

export interface Analysis {
  diagnostics: Diagnostic[];
  names: Declared[];
}

/**
 * What a command wrote: `out` its answer, `warning` egglog's, `check` a verdict as JSON; and
 * `schedule`, before one that may never end.
 */
export type Write = (kind: "out" | "warning" | "check" | "schedule", text: string) => void;

/** How a run ended: the error as egglog words it, and at its place. */
export interface Outcome {
  report: string | null;
  diagnostics: Diagnostic[];
  /** Whether egglog itself ended, with its e-graph. */
  stopped?: true;
}

/** The data of a graph item (the framework's docs/protocol.md §5.3). */
interface Graph {
  nodes: { id: string; label: string; kind?: string }[];
  edges: { from: string; to: string; label?: string }[];
}

interface Bindings {
  initSync(init: { module: WebAssembly.Module }): unknown;
  analyse(text: string): string;
  run(prelude: string, text: string, firstLine: number, write: Write): string;
  graph(): string;
}

declare const makeGlue: () => Bindings;
declare const __EGGLOG_VERSION__: string;

export const VERSION = __EGGLOG_VERSION__;

export interface Engine {
  analyse(text: string): Analysis;
  /** Runs a program, whose first `firstLine` lines are the page's. */
  run(prelude: string, text: string, firstLine: number, write: Write): Outcome;
  /** The e-graph of the last run, `null` without one, and the tables not drawn whole. */
  graph(): { graph: Graph | null; omitted: string[] } | null;
}

export async function loadEngine(): Promise<Engine> {
  const module = await WebAssembly.compileStreaming(fetch("egglog_playground_bg.wasm"));
  const start = (): Bindings => {
    const bindings = makeGlue();
    bindings.initSync({ module });
    return bindings;
  };
  let bindings = start();
  /** Calls the instance; a call that throws has spent it, and the next gets a new one. */
  const guarded = <T>(call: (b: Bindings) => string): T => {
    try {
      return JSON.parse(call(bindings)) as T;
    } catch (error) {
      bindings = start();
      throw error;
    }
  };
  return {
    analyse: (text) => guarded((b) => b.analyse(text)),
    run: (prelude, text, firstLine, write) => {
      try {
        return guarded((b) => b.run(prelude, text, firstLine, write));
      } catch (error) {
        // A panic comes as an error of the glue's; what the machine ends is no panic.
        const spent = error instanceof WebAssembly.RuntimeError || error instanceof RangeError;
        const message = error instanceof Error ? error.message : String(error);
        const report = spent ? "egglog ran out of memory or stack" : `egglog stopped: ${message}`;
        return { report, diagnostics: [], stopped: true };
      }
    },
    graph: () => guarded((b) => b.graph()),
  };
}
