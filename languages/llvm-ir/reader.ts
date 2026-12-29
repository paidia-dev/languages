/**
 * LLVM's reader, verifier, lint and interpreter (ir.cpp, built to ir.wasm): a text in, what they
 * say of it out. Lines and columns count from 0, columns in bytes (text.ts turns them round).
 */
import { Files, Wasi } from "../wasi.ts";

/** From line and column to line and column. */
export type Place = [line: number, column: number, endLine: number, endColumn: number];

/** What LLVM says of a text, or finds that this package cannot run. */
export interface Problem {
  /**
   * `syntax`: the reader stopped there. `verifier`: a module LLVM refuses. `lint`: LLVM's lint.
   * `asm`, `module asm`, `intrinsic`, `type`: another processor's, its name or text the message.
   * `pointers`: of a width no program has here, the message. `bytes`: the highest byte first.
   * `layout`: a structure, the message, that lies otherwise in the machine's memory than in
   * WebAssembly's. `other`: a function that is not Linux's here, its name the message; `rounding`:
   * one that sets or reads what WebAssembly has not.
   * `varargs`: reads what `va_start` left as the text's machine keeps it. `more`: the reader found
   * this many errors and looked no further.
   */
  kind:
    | "syntax"
    | "verifier"
    | "lint"
    | "asm"
    | "module asm"
    | "intrinsic"
    | "type"
    | "pointers"
    | "bytes"
    | "layout"
    | "other"
    | "rounding"
    | "varargs"
    | "more"
    | "stopped";
  range: Place;
  message: string;
}

/** A function's names as the text has them ("%x", "%0", "@main"), and the types of its values. */
export interface FunctionNames {
  name: string;
  type: string;
  range?: Place;
  values: [name: string, type: string, line: number, column: number][];
  blocks: [name: string, line: number, column: number][];
}

export interface Checked {
  problems: Problem[];
  /** The module's target, "" for none. Missing, as all below, if the text cannot be read. */
  triple?: string;
  /** How many bits a pointer has in the text's data layout. */
  pointer?: number;
  functions?: FunctionNames[];
  globals?: [name: string, type: string][];
}

export interface FlowGraph {
  name: string;
  nodes: { id: string; range: Place }[];
  edges: { from: string; to: string; label: string }[];
}

/** `main`: the text has no `main`; `form`: one with other parameters than C has for it. */
export type NoStart = "main" | "form";

export interface Prepared {
  text: string;
  /** Whether the text is one for a 64-bit machine: its pointers have 64 bits. */
  wide: boolean;
  /** Why no program starts at it, if none does. */
  noStart: NoStart | "";
}

/** A text that `opt` made: each mapping gives the lines `from` to `to` of it the line `line`. */
export interface Finished {
  text: string;
  mappings: [from: number, to: number, line: number][];
}

/** A step of the interpreter: its number, the line, the function and what came of it. */
export type Step = [number: number, line: number, of: string, value: string];

export interface Interpreted {
  /**
   * How it ended: `ended` by itself with `status`; `undefined`: behaviour LLVM leaves undefined;
   * `poison`: `main` returned it; `unknown`: something the interpreter does not know; `steps`: more
   * than it may take; `printed`: more output than it keeps; `error`: another limit; `memory`: no
   * room for its variables.
   */
  kind:
    | "ended"
    | "undefined"
    | "poison"
    | "aborted"
    | "unknown"
    | "steps"
    | "printed"
    | "error"
    | "memory"
    | NoStart;
  status?: number;
  message?: string;
  /** The line of the last instruction. */
  line?: number;
  /** Where it was at a failure, in LLVM's words. */
  stack?: string;
  printed?: string;
  /** All of them, and how many are in the C library's functions: those are not listed. */
  steps?: number;
  hidden?: number;
  first?: Step[];
  last?: Step[];
}

export interface Limits {
  argv: string[];
  stdin: string;
  steps: number;
  /** How many of its first steps are listed. */
  first: number;
  memory: number;
  depth: number;
}

interface Exports {
  memory: WebAssembly.Memory;
  text(size: number): number;
  room(size: number): number;
  call(at: number, size: number): number;
  size(): number;
}

/** Why a call ended without an answer. */
export class Stopped extends Error {}

/** Each call but `check` is for a text that `check` finds no error in, and throws `Stopped`. */
export class Reader {
  readonly #module: WebAssembly.Module;
  #instance: WebAssembly.Instance | undefined;

  constructor(module: WebAssembly.Module) {
    this.#module = module;
  }

  #start(): WebAssembly.Instance {
    const wasi = new Wasi({ files: new Files(), args: ["ir"], write: () => {} });
    const instance = new WebAssembly.Instance(this.#module, {
      wasi_snapshot_preview1: wasi.imports as WebAssembly.ModuleImports,
    });
    const ended = wasi.run(instance, "_initialize");
    if ("error" in ended) throw ended.error;
    return instance;
  }

  #call<T>(what: string, text: string): T {
    this.#instance ??= this.#start();
    const { memory, ...ir } = this.#instance.exports as unknown as Exports;
    const write = (content: string, room: (size: number) => number) => {
      const bytes = new TextEncoder().encode(content);
      const at = room(bytes.length);
      new Uint8Array(memory.buffer, at, bytes.length).set(bytes);
      return [at, bytes.length] as const;
    };
    let answer: T | null;
    try {
      write(text, ir.text);
      const at = ir.call(...write(what, ir.room));
      answer = JSON.parse(new TextDecoder().decode(new Uint8Array(memory.buffer, at, ir.size())));
    } catch (error) {
      // Its memory is in no known state: the next call starts anew.
      this.#instance = undefined;
      throw new Stopped(String(error instanceof Error ? error.message : error));
    }
    if (answer === null) throw new Stopped("the text has an error");
    return answer;
  }

  check(text: string): Checked {
    try {
      return this.#call("check", text);
    } catch (error) {
      if (!(error instanceof Stopped)) throw error;
      const message = `LLVM's reader stopped at this text: ${error.message}`;
      return { problems: [{ kind: "stopped", range: [0, 0, 0, 0], message }] };
    }
  }
  graph(text: string): FlowGraph[] {
    return this.#call("graph", text);
  }
  /** `small`: every function asks for little code, which is what -Os is to LLVM. */
  prepare(what: "opt" | "listing" | "run", text: string, small: boolean): Prepared {
    return this.#call(`prepare ${what}${small ? " size" : ""}`, text);
  }
  finish(text: string): Finished {
    return this.#call("finish", text);
  }
  interpret(text: string, limits: Limits): Interpreted {
    return this.#call(`interpret ${JSON.stringify(limits)}`, text);
  }
}

/** Loads the module from the package's files. */
export const loadReader = async () =>
  new Reader(await WebAssembly.compileStreaming(fetch("ir.wasm")));
