/**
 * ClojureScript's compiler and its libraries, as both workers use them (engine/): `runtime.js`,
 * `compiler.js` and `libraries.json`, compiled from ClojureScript's own sources.
 */
import { consoleOf } from "../javascript/console.ts";
import { textOf } from "../javascript/table.ts";
import { type Made, newInstance, putBack, type Unit } from "./instance.ts";

/** The program's name in messages, and that of what a page runs before it. */
export const FILE = "main.cljs";
export const SETUP = "setup.cljs";
/** A page's tests. */
export const TESTS = "tests.cljs";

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
  /** Compiles a program to run. Its macros run as it is compiled, and `print` gets what they print. */
  compile(sources: Source[], print: (text: string) => void): Promise<Program>;
  /** Makes the next program's compiler, if the last one's is used up: what a run leaves to its end. */
  renew(): void;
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

  let told: (text: string) => void = () => {};
  const make = () => {
    putBack();
    const tell = (text: string) => told(text);
    const instance: ReturnType<typeof newInstance> = newInstance({
      console: consoleOf(
        {
          print: (_, text) => tell(text),
          table: (table) => tell(`${textOf(table)}\n`),
        },
        // Nothing prints before the instance is there.
        (value) => instance.runtime.printed(value),
      ),
    });
    instance.runtime.prepare(tell, tell, []);
    const { compiler, macros } = scope.cljsCompiler.call(instance.global, instance.made);
    compiler.start(libraries, macros);
    return { compiler, instance };
  };
  let current: ReturnType<typeof make> | undefined = make();

  const compile = async (sources: Source[], print: typeof told): Promise<Program> => {
    current ??= make();
    told = print;
    const { compiler, instance } = current;
    compiler.open(sources, false);
    for (let macro = compiler.step(); macro; macro = compiler.step()) {
      // A program's macros can change the compiler they run in: it is this program's alone.
      current = undefined;
      instance.enter(macro.namespace ?? "");
      const { functions } = await instance.load([macro]);
      for (const define of functions) define();
    }
    return { ...compiler.result(), place: compiler.place };
  };

  // One program at a time: the compiler holds the one it works on.
  let last: Promise<unknown> = Promise.resolve();
  return {
    compile: (sources, print) => {
      const compiled = last.then(() => compile(sources, print));
      last = compiled.catch(() => {});
      return compiled;
    },
    renew: () => {
      // After what waits to be compiled.
      last = last.then(() => {
        current ??= make();
      });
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
