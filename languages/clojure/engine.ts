/**
 * SCI, the Small Clojure Interpreter, as both workers use it: `sci.js`, compiled from
 * engine/src/page/engine.cljs by ClojureScript.
 */

/** A place where the program calls something. Lines and columns count from 1. */
export interface Call {
  /** `user/area` in a function, the namespace alone at the top level. */
  name: string;
  file: string;
  line: number;
  column: number;
}

/** An error, as engine.cljs takes it apart. */
export interface Thrown {
  message: string;
  file?: string | null;
  line?: number | null;
  column?: number | null;
  /** The data of an `ex-info`, printed. */
  data?: string | null;
  /** The program's calls it came through, the innermost first. */
  calls: Call[];
}

/** What is known of a name: a var, a special form, or a namespace's prefix. */
export interface Described {
  name: string;
  /** What completion shows and writes: the name with its namespace's prefix. */
  label?: string;
  ns?: string | null;
  arglists?: string[] | null;
  doc?: string | null;
  macro?: boolean;
  function?: boolean;
  special?: boolean;
  namespace?: boolean;
  /** Whether it belongs to the document or to a namespace the reader named. */
  own?: boolean;
  /** Where the document defines it. */
  line?: number | null;
  column?: number | null;
}

export interface Engine {
  /** Runs `text` after `setup`. `write` gets what it prints: 1 is stdout, 2 stderr. */
  run(
    setup: string,
    text: string,
    argv: string[],
    stdin: string,
    write: (stream: 1 | 2, text: string) => void,
  ): { value?: string | null; error?: Thrown };
  /** The document's errors, without running it; the next calls answer about this document. */
  analyse(text: string): Thrown[];
  describe(name: string): Described | null | undefined;
  complete(prefix: string): Described[] | null | undefined;
}

/** The program's name in messages. */
export const FILE = "main.clj";

export function loadEngine(): Engine {
  const scope = globalThis as unknown as {
    importScripts(path: string): void;
    SCI_DISABLE_JIT: boolean;
    page: { engine: Engine };
  };
  // SCI can compile hot code to JavaScript, which the worker's policy refuses. It reads this as it
  // loads, before it tries.
  scope.SCI_DISABLE_JIT = true;
  scope.importScripts("sci.js");
  return scope.page.engine;
}
