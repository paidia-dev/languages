/**
 * ClojureScript's compiler and its libraries, as both workers use them (engine/): `runtime.js`,
 * `compiler.js` and `libraries.json`, compiled from ClojureScript's own sources.
 */
import { type Made, newInstance, type Unit } from "./instance.ts";

/** The program's name in messages, and that of what a page runs before it. */
export const FILE = "main.cljs";
export const SETUP = "setup.cljs";

/** One text of a program. */
export interface Source {
  file: string;
  text: string;
  /** How many of its first lines the reader does not see: line 1 is the one after them. */
  hidden: number;
}

/** What the compiler says of a program. Lines and columns count from 1, hidden lines from 0 down. */
export interface Problem {
  severity: "error" | "warning" | "hint";
  message: string;
  file?: string | null;
  line?: number | null;
  column?: number | null;
}

/** What is known of a name: a var, a macro, a special form, or a namespace's prefix. */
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

/** engine/src/page/compiler.cljs. */
interface Compiler {
  start(libraries: Record<string, string>, macros: Record<string, () => void>): void;
  open(sources: Source[], editor: boolean): void;
  step(): Unit | null | undefined;
  result(): { units: Unit[]; problems: Problem[] };
  place(unit: Unit, line: number, column: number): { line: number; column: number } | null;
  describe(name: string): Described | null | undefined;
  complete(prefix: string): Described[] | null | undefined;
}

/** A program compiled: the forms before the first error, and what is wrong with it. */
export interface Program {
  units: Unit[];
  problems: Problem[];
  /** Where in the reader's text a place of a unit's code comes from; both of the code's count from 0. */
  place: Compiler["place"];
}

export interface Engine {
  /** Compiles a program to run. Its macros run as it is compiled. */
  compile(sources: Source[]): Promise<Program>;
  /** The document's problems, without running any of it; the next calls answer about this document. */
  analyse(text: string): Problem[];
  describe: Compiler["describe"];
  complete: Compiler["complete"];
}

export async function loadEngine(): Promise<Engine> {
  const scope = globalThis as unknown as {
    importScripts(...paths: string[]): void;
    cljsCompiler(
      this: unknown,
      runtime: Made,
    ): { compiler: Compiler; macros: Record<string, () => void> };
  };
  scope.importScripts("runtime.js", "compiler.js");
  const libraries = (await (await fetch("libraries.json")).json()) as Record<string, string>;

  const make = () => {
    // Macros print nowhere.
    const instance = newInstance({ console: {} });
    const { compiler, macros } = scope.cljsCompiler.call(instance.global, instance.made);
    compiler.start(libraries, macros);
    return { compiler, instance };
  };
  let current: ReturnType<typeof make> | undefined = make();

  const compile = async (sources: Source[]): Promise<Program> => {
    current ??= make();
    const { compiler, instance } = current;
    compiler.open(sources, false);
    for (let macro = compiler.step(); macro; macro = compiler.step()) {
      // A program's macros can change the compiler they run in: it is this program's alone.
      if (current) {
        current = undefined;
        // Made while nothing waits for it.
        setTimeout(() => {
          current ??= make();
        }, 100);
      }
      instance.enter(macro.namespace ?? "");
      const { functions } = await instance.load([macro]);
      for (const define of functions) define();
    }
    return { ...compiler.result(), place: compiler.place };
  };

  // One program at a time: the compiler holds the one it works on.
  let last: Promise<unknown> = Promise.resolve();
  return {
    compile: (sources) => {
      const compiled = last.then(() => compile(sources));
      last = compiled.catch(() => {});
      return compiled;
    },
    analyse: (text) => {
      current ??= make();
      const { compiler } = current;
      compiler.open([{ file: FILE, text, hidden: 0 }], true);
      compiler.step();
      return compiler.result().problems;
    },
    describe: (name) => current?.compiler.describe(name),
    complete: (prefix) => current?.compiler.complete(prefix),
  };
}
