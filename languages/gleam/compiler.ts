/**
 * Gleam's compiler in WebAssembly (compiler/src/lib.rs), as the run worker uses
 * it. The worker file is wasm-bindgen's glue (`--target no-modules`, which
 * defines the global `wasm_bindgen`) followed by the worker's code (build.ts
 * joins them), one classic script.
 *
 * Starting means loading the module and analysing the standard library's
 * sources once (from `project.json`, stdlib.ts), and those of the packages a
 * site added (packages.ts); after that a program is analysed against their
 * interfaces.
 */
import type { Range } from "@paidia/protocol";
import type { GleamPackage } from "./packages.ts";

export interface Problem {
  range: Range;
  severity: 1 | 2;
  message: string;
  /** Its place is in the page's tests. */
  tests?: boolean;
}

export interface Analysis {
  ok: boolean;
  diagnostics: Problem[];
  code?: string;
  /** The code of the page's tests. */
  tests?: string;
}

export type Target = "javascript" | "erlang";

interface Bindings {
  initialise_panic_hook(): void;
  load_stdlib(sources: string, codegen: boolean): string;
  load_library(gleamToml: string, sources: string, codegen: boolean): string;
  analyse(source: string, target: Target, tests?: string): string;
}

declare const wasm_bindgen: ((init: { module_or_path: Promise<Response> }) => Promise<unknown>) &
  Bindings;

export interface Compiler {
  /** The program `source`, the module `main`; and a page's tests, the module `main_test`. */
  analyse(source: string, target: Target, tests?: string): Analysis;
}

/** Where a project holds the standard library's modules (stdlib.ts). */
export const STDLIB_SRC = "build/packages/gleam_stdlib/src/";

/** The standard library's sources in a project's files, by path below `src/`. */
export function stdlibSources(project: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(project)
      .filter(([path]) => path.startsWith(STDLIB_SRC) && path.endsWith(".gleam"))
      .map(([path, text]) => [path.slice(STDLIB_SRC.length), text]),
  );
}

async function load(packages: readonly GleamPackage[]): Promise<Compiler> {
  const [, project] = await Promise.all([
    wasm_bindgen({ module_or_path: fetch("gleam_playground_bg.wasm") }),
    fetch("project.json").then((r) => r.json() as Promise<Record<string, string>>),
  ]);
  wasm_bindgen.initialise_panic_hook();
  wasm_bindgen.load_stdlib(JSON.stringify(stdlibSources(project)), false);
  for (const { toml, sources } of packages)
    wasm_bindgen.load_library(toml, JSON.stringify(sources), false);
  return {
    analyse: (...asked) => JSON.parse(wasm_bindgen.analyse(...asked)) as Analysis,
  };
}

/**
 * The compiler, with `packages`, each after those it depends on. A panic in WebAssembly is a trap that leaves the compiler's state
 * half-way: after the call that failed, `use` loads the library again, which
 * resets that state (wasm-bindgen's glue keeps one instance, so this is not a
 * new one), and rethrows.
 */
export async function createCompiler(
  packages: readonly GleamPackage[],
): Promise<{ use<T>(f: (c: Compiler) => T): Promise<T> }> {
  let compiler = await load(packages);
  return {
    use: async (f) => {
      try {
        return f(compiler);
      } catch (error) {
        compiler = await load(packages);
        throw error;
      }
    },
  };
}
