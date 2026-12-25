/**
 * Effekt's compiler, as the two workers (./compiler.ts, ./lsp.ts) and the
 * checks use it. The compiler is the Scala.js build of Effekt's compiler that
 * effekt-lang.org's online editor runs, loaded as a classic script
 * (`effekt-compiler.js`, written by ./build.ts) that defines these globals:
 *
 *   effektCompiler   the compiler's `effekt` export. Its one class,
 *                    `LanguageServer()`, is a compiler over an in-memory file
 *                    system that holds the standard library (`common/`, `js/`)
 *   effektVersion    the release, e.g. "0.90.0"
 *   effektStdlib     the standard library's module names, for completing imports
 *
 * Both workers load the same file, so the browser fetches it once.
 */
import type { Diagnostic as Reported } from "@paidia/protocol";

/** A position in LSP's terms: lines and columns from 0. */
export interface Position {
  line: number;
  character: number;
}

export interface Diagnostic {
  range: { start: Position; end: Position };
  /** LSP's: 1 error, 2 warning, 3 information, 4 hint. */
  severity?: 1 | 2 | 3 | 4;
  /** The text, with the compiler's notes and help after it, indented (`  * help: Did you mean count?`). */
  message: string;
  /** The compiler's: `effekt` and the phase that reported it, as `effekt [typer]`. */
  source?: string;
}

/** A diagnostic of the compiler's as the protocol has it: plain objects, which the compiler's are not. */
export function reported({ range, severity, source, message }: Diagnostic): Reported {
  const start = range?.start ?? ORIGIN;
  const end = range?.end ?? start;
  return {
    range: {
      start: { line: start.line, character: start.character },
      end: { line: end.line, character: end.character },
    },
    severity: severity ?? 1,
    source: source ?? "effekt",
    message: String(message),
  };
}

/** The compiler's `LanguageServer`, the part used. */
export interface Compiler {
  writeFile(path: string, text: string): void;
  readFile(path: string): string;
  /** The diagnostics of the type check of a file, which the compiler keeps for `infoAt`. */
  typecheck(path: string): ArrayLike<Diagnostic>;
  /**
   * Markdown about the symbol at a position, or null. Answers after a type error too; after a
   * parse or name error, null.
   */
  infoAt(path: string, position: Position): string | null;
  /** Compiles a file for the `js-web` backend; the result is the path of the program. Throws the errors. */
  compileFile(path: string): string;
}

interface Scope {
  effektCompiler?: { LanguageServer(): Compiler };
  effektVersion?: string;
  effektStdlib?: string[];
  importScripts(...urls: string[]): void;
}

/** The program's main file, as the compiler names it. */
export const MAIN = "main.effekt";

/** The package's own modules (`modules.json`): module path to source. */
export type Modules = Record<string, string>;

export interface Engine {
  compiler: Compiler;
  version: string;
  /** The module paths `import` may name: the standard library's and the package's. */
  stdlib: string[];
  modules: string[];
}

/** Loads the compiler in a worker, and the package's modules into its file system. */
export async function load(): Promise<Engine> {
  const scope = globalThis as unknown as Scope;
  scope.importScripts("effekt-compiler.js");
  const modules = (await (await fetch("modules.json")).json()) as Modules;
  return open(scope, modules);
}

/** The compiler a script has defined, with `modules` written to its file system. */
export function open(
  scope: Pick<Scope, "effektCompiler" | "effektVersion" | "effektStdlib">,
  modules: Modules,
): Engine {
  if (!scope.effektCompiler) throw new Error("effekt-compiler.js did not define the compiler");
  const compiler = scope.effektCompiler.LanguageServer();
  for (const [name, text] of Object.entries(modules)) compiler.writeFile(`${name}.effekt`, text);
  return {
    compiler,
    version: scope.effektVersion ?? "",
    stdlib: scope.effektStdlib ?? [],
    modules: Object.keys(modules),
  };
}

let lastWrite = -1;

/**
 * Writes the main file. The compiler's cache tells the versions of a file
 * apart by the time of the write, in milliseconds, so two writes are never
 * made in the same one.
 */
export function writeMain(compiler: Compiler, text: string): void {
  while (Date.now() <= lastWrite) {
    // Less than a millisecond.
  }
  compiler.writeFile(MAIN, text);
  lastWrite = Date.now();
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

/** The origin: where a message without a position goes. */
export const ORIGIN: Position = { line: 0, character: 0 };

/**
 * The messages of a failed `compileFile`, one formatted text:
 * `[error] main.effekt:1:1: No main function defined [deadcode-elimination]`, a message
 * running to the next one. The phase that ends its first line becomes the source, as
 * `typecheck` gives it (`effekt [deadcode-elimination]`). Those about other files (the
 * compiler keeps the errors of earlier ones) are dropped.
 */
export function compileErrors(text: string): Diagnostic[] {
  const found: Diagnostic[] = [];
  let current: {
    line: number;
    character: number;
    severity: 1 | 2;
    source: string;
    lines: string[];
  } | null = null;
  const finish = () => {
    if (current && current.line >= 0) {
      const start = { line: current.line, character: current.character };
      found.push({
        range: { start, end: start },
        severity: current.severity,
        source: current.source,
        message: current.lines.join("\n").trim(),
      });
    }
    current = null;
  };
  for (const line of text.split("\n")) {
    const head = /^\[(error|warning)\] ([^:\n]+):(\d+):(\d+): ?(.*)$/.exec(line);
    if (head) {
      finish();
      const mine = head[2] === MAIN;
      const first = /^(.*?) \[([a-z][a-z0-9-]*)\]$/.exec(head[5] ?? "");
      current = {
        line: mine ? Number(head[3]) - 1 : -1,
        character: Number(head[4]) - 1,
        severity: head[1] === "error" ? 1 : 2,
        source: first ? `effekt [${first[2]}]` : "effekt",
        lines: [first ? (first[1] ?? "") : (head[5] ?? "")],
      };
    } else if (current) current.lines.push(line);
  }
  finish();
  if (found.length === 0 && text.trim() !== "")
    found.push({
      range: { start: ORIGIN, end: ORIGIN },
      severity: 1,
      source: "effekt",
      message: text.trim(),
    });
  return found;
}
