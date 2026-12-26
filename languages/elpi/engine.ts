/**
 * Elpi in the run worker: its interface for JavaScript (webrunner/web_api.ml), compiled by OCaml's
 * WebAssembly or JavaScript backend. The variant's files have one of the two scripts.
 *
 * Each run has an instance of its own: what a program leaves behind (an open channel, a file it
 * wrote, input it did not read) goes with it. One is made ready ahead, so that a run does not wait
 * for its start.
 */
import { loadOcaml } from "../ocaml-script.ts";
import { reason } from "./program.ts";

/** A place, in bytes of the text called `source`; `line` counts from 1. */
export interface Loc {
  source: string;
  line: number;
  column: number;
  start: number;
  stop: number;
}

interface Flags {
  maxErrors: number;
}

/** What Elpi says is wrong: an error, or a warning with its `id`. */
export interface Fault {
  id?: string;
  component: string;
  loc: Loc | null;
  message: string;
}

/** Values of Elpi's own: only it can read them. */
declare const opaque: unique symbol;
type Opaque<Name extends string> = { readonly [opaque]: Name };
export type Program = Opaque<"program">;
export type Query = Opaque<"query">;

export type Outcome =
  | { outcome: "success"; assignments: Record<string, string>; constraints: string; state: string }
  | { outcome: "failure" };

interface Api {
  Setup: {
    init(options: {
      fileResolver(unit: string, cwd: string | null): string;
      fileReader(path: string): string | null;
    }): Opaque<"elpi">;
    setChannels(
      channels: { stdin(): string; stdout(text: string): void; stderr(text: string): void },
      width: number,
    ): void;
    addFile(name: string, content: string): void;
    flush(): void;
  };
  Parse: {
    programFrom(
      elpi: Opaque<"elpi">,
      text: string,
      options: { source: string; flags?: Flags },
    ): { program: Opaque<"ast">; errors: Fault[]; warnings: Fault[] };
    query(
      elpi: Opaque<"elpi">,
      text: string,
      options: { source: string },
    ): { query?: Opaque<"goal">; error?: Fault; warnings: Fault[] };
  };
  Compile: {
    program(
      elpi: Opaque<"elpi">,
      ast: Opaque<"ast">,
      options: { flags?: Flags },
    ): { program: Program; errors: Fault[]; warnings: Fault[] };
    query(
      program: Program,
      goal: Opaque<"goal">,
    ): { query?: Query; error?: Fault; warnings: Fault[] };
    optimize(query: Query): Opaque<"executable">;
  };
  Execute: {
    loop(
      executable: Opaque<"executable">,
      next: (outcome: Outcome) => boolean,
      options: Record<string, never>,
    ): void;
  };
}

export type Stream = "stdout" | "stderr";

/** What a run gives the program, and where its output goes. */
export interface Surroundings {
  files: ReadonlyMap<string, string>;
  stdin: string;
  /** Hears of a read that finds the input at its end. */
  atEnd?(): void;
  print(stream: Stream, text: string): void;
}

const scope = globalThis as unknown as {
  playground: { files: readonly string[] };
  __elpiApiReady?: (api: Api) => void;
};

const WASM = "web_api.bc.wasm.js";
const JS = "web_api.bc.js";

/** The width of the lines Elpi breaks: its command's, on a terminal of no known width. */
const WIDTH = 80;

/** The most errors a pass of the compiler finds before it gives up: the command's number. */
const MAX_ERRORS = 5;

/** The name of the reader's code among the files. */
export const MAIN = "main.elpi";

/** `path` beside a file of the directory `cwd`: without `.` and `..`, and without a first slash. */
export function beside(cwd: string | null, path: string): string {
  const parts: string[] = [];
  for (const part of `${path.startsWith("/") ? "" : (cwd ?? "")}/${path}`.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== "" && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

/**
 * The file an `accumulate` names, as Elpi's command finds it: also `.mod` where it says `.elpi`,
 * and the other way round.
 */
export function found(
  files: ReadonlyMap<string, string>,
  cwd: string | null,
  unit: string,
): string | undefined {
  const path = beside(cwd, unit);
  const other = path.endsWith(".elpi")
    ? path.replace(/\.elpi$/, ".mod")
    : path.replace(/\.mod$/, ".elpi");
  return files.has(path) ? path : files.has(other) ? other : undefined;
}

export class Elpi {
  readonly #api: Api;
  readonly #elpi: Opaque<"elpi">;
  #files: ReadonlyMap<string, string> = new Map();

  constructor(api: Api) {
    this.#api = api;
    // Its builtins are read here once: the files come with the run.
    this.#elpi = api.Setup.init({
      fileResolver: (unit, cwd) => {
        const path = found(this.#files, cwd, unit);
        if (path === undefined) throw new Error(`There is no file ${unit} beside the code.`);
        return path;
      },
      fileReader: (path) => this.#files.get(path) ?? null,
    });
  }

  /** Gives the program its files, its input, and where it prints. */
  open({ files, stdin, atEnd, print }: Surroundings): void {
    this.#files = files;
    for (const [name, text] of files) this.#api.Setup.addFile(name, bytes(text));
    let input = bytes(stdin);
    const printing = (stream: Stream) => {
      // A character may come in two parts.
      const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
      return (text: string) =>
        print(stream, decoder.decode(Uint8Array.from(text, code), { stream: true }));
    };
    this.#api.Setup.setChannels(
      {
        stdin: () => {
          const rest = input;
          if (rest === "") atEnd?.();
          input = "";
          return rest;
        },
        stdout: printing("stdout"),
        stderr: printing("stderr"),
      },
      WIDTH,
    );
  }

  /** What the program printed and Elpi still holds. */
  flush(): void {
    this.#api.Setup.flush();
  }

  /**
   * The program, unless it has errors: as many as Elpi's command tells, in its order. The
   * warnings are of what was checked.
   */
  compile(text: string): { program?: Program; faults: Fault[]; warnings: Fault[] } {
    const faults: Fault[] = [];
    const warnings: Fault[] = [];
    try {
      const flags = { maxErrors: MAX_ERRORS };
      const parsed = this.#api.Parse.programFrom(this.#elpi, text, { source: MAIN, flags });
      faults.push(...parsed.errors);
      warnings.push(...parsed.warnings);
      // What could be parsed is checked too.
      const compiled = this.#api.Compile.program(this.#elpi, parsed.program, { flags });
      faults.push(...compiled.errors);
      warnings.push(...compiled.warnings);
      if (faults.length === 0) return { program: compiled.program, faults, warnings };
    } catch (error) {
      faults.push(thrown(error));
    }
    return { faults: faults.sort(byPlace), warnings };
  }

  /** A goal, unless it has an error; its places are in the text called `source`. */
  query(
    program: Program,
    goal: string,
    source: string,
  ): { query?: Query; error?: Fault; warnings: Fault[] } {
    try {
      const parsed = this.#api.Parse.query(this.#elpi, goal, { source });
      if (!parsed.query) return parsed as { error?: Fault; warnings: Fault[] };
      const compiled = this.#api.Compile.query(program, parsed.query);
      return { ...compiled, warnings: [...parsed.warnings, ...compiled.warnings] };
    } catch (error) {
      return { error: thrown(error), warnings: [] };
    }
  }

  /** Gives each answer of a query to `next`, which says whether to look for another. */
  solve(query: Query, next: (outcome: Outcome) => boolean): void {
    this.#api.Execute.loop(this.#api.Compile.optimize(query), next, {});
  }
}

/** The order in which Elpi's command tells the errors: those without a place come last. */
function byPlace({ loc: a }: Fault, { loc: b }: Fault): number {
  if (!a || !b) return Number(!a) - Number(!b);
  return a.source === b.source ? a.start - b.start : a.source < b.source ? -1 : 1;
}

/** What Elpi throws, as a fault: what a check that stops at its first error found, or what ended it. */
function thrown(error: unknown): Fault {
  const { component = "", loc = null } = error as Partial<Fault>;
  return { component, loc, message: reason(error) };
}

const code = (c: string): number => c.charCodeAt(0);

/** A text as a string of bytes: a channel of OCaml holds bytes. */
function bytes(text: string): string {
  let all = "";
  for (const byte of new TextEncoder().encode(text)) all += String.fromCharCode(byte);
  return all;
}

async function load(): Promise<Elpi> {
  const ready = new Promise<Api>((resolve) => {
    scope.__elpiApiReady = resolve;
  });
  return new Elpi(await loadOcaml(scope.playground.files.includes(WASM) ? WASM : JS, ready));
}

/** Ends when the last load does: an instance says that it is ready by a global name they share. */
let turn: Promise<void> = Promise.resolve();
let ahead: Promise<Elpi> | undefined;

/** Loads an instance for the next run, unless one is there. */
export function prepare(): Promise<Elpi> {
  if (ahead) return ahead;
  ahead = turn.then(load);
  turn = ahead.then(
    () => {},
    () => {},
  );
  return ahead;
}

/** An instance no run has used. */
export function fresh(): Promise<Elpi> {
  const taken = prepare();
  ahead = undefined;
  return taken;
}
