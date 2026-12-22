/**
 * Abella in this worker: its library compiled by OCaml's WebAssembly or JavaScript backend,
 * with the adapter playground/abella_playground.ml, which puts `playgroundAbella` into the
 * global object. The variant's files have one of the two scripts.
 *
 * A stack that is full, or a memory that is, ends the code in the middle of what it did. The
 * prover then starts anew (`restart`), and marks of the one before are worth nothing.
 */
import { loadOcaml } from "../ocaml-script.ts";

/** The prover's whole state after a command: an OCaml value, opaque here. */
declare const mark: unique symbol;
export interface Mark {
  readonly [mark]: true;
}

/** What the prover says: `info` or `error`, and the text. */
export type Said = [severity: string, text: string];

export interface Outcome {
  status: "done" | "failed" | "quit";
  said: Said[];
  /** Of a failure: `parse`, `syntax`, `type`, `error`, `time`, `stack` or `memory`. */
  kind?: string;
  message?: string;
  /** Where, in bytes of the document; the command as a whole when it is null. */
  range?: [number, number] | null;
}

export interface Goal {
  name: string;
  /** The bullet that has to come before this goal. */
  bullet: string | null;
  variables: [names: string[], type: string][];
  instances: [name: string, term: string][];
  hypotheses: [names: string[], formula: string][];
  conclusion: string;
}

export interface Proof {
  theorem: string;
  focused: boolean;
  goals: Goal[];
  /** Goals that `Set subgoals` keeps from being shown. */
  hidden: number;
  /** With no goal in focus: the bullet that takes the next one. */
  bullet: string | null;
}

export interface Scan {
  /** Each command's start and end, its line from 1, and the offset where that line starts. */
  commands: [from: number, to: number, line: number, bol: number][];
  error: { message: string; from: number; to: number } | null;
}

interface Adapter {
  version: string;
  start(files: string): Mark;
  scan(text: string): string;
  run(
    mark: Mark,
    command: string,
    offset: number,
    line: number,
    bol: number,
    ms: number,
  ): [string, Mark];
  finish(mark: Mark): string;
  goals(mark: Mark): string;
  describe(mark: Mark, name: string, local: boolean): string;
  names(mark: Mark): string;
  declares(command: string): string;
  theorems(mark: Mark, names: string): string;
}

const scope = globalThis as unknown as {
  playground: { files: readonly string[] };
  playgroundAbella?: Adapter;
  playgroundReady?: () => void;
};

const WASM = "abella_playground.bc.wasm.js";
const JS = "abella_playground.bc.js";

/** The prover's code ended in the middle: the stack or the memory was full. */
export class Fault extends Error {
  readonly kind: "stack" | "memory" | "error";
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
    // What each browser says of a full stack: a RangeError, Firefox's InternalError.
    this.kind = /call stack|too much recursion|stack overflow/i.test(this.message)
      ? "stack"
      : /memory|allocat/i.test(this.message)
        ? "memory"
        : "error";
  }
}

export class Engine {
  /** How often the prover started: marks belong to one start. */
  generation = 0;
  #adapter: Adapter | undefined;
  #files: string | undefined;
  #starting: Promise<void> | undefined;

  /** Starts the prover, or starts it anew. */
  restart(): Promise<void> {
    this.#starting ??= this.#load().finally(() => {
      this.#starting = undefined;
    });
    return this.#starting;
  }

  /** Waits for a start that is under way. */
  async ready(): Promise<void> {
    await this.#starting;
  }

  async #load(): Promise<void> {
    const ready = new Promise<void>((resolve) => {
      scope.playgroundReady = resolve;
    });
    await loadOcaml(scope.playground.files.includes(WASM) ? WASM : JS, ready);
    this.#adapter = scope.playgroundAbella as Adapter;
    this.#files = undefined;
    this.generation++;
  }

  #call<T>(use: (adapter: Adapter) => T): T {
    try {
      return use(this.#adapter as Adapter);
    } catch (error) {
      throw new Fault(error);
    }
  }

  /** A session with `files` beside the document (JSON, `[name, text][]`): the mark at its start. */
  start(files: string): Mark {
    this.#files = files;
    return this.#call((a) => a.start(files));
  }

  scan(text: string): Scan {
    return this.#call((a) => JSON.parse(a.scan(text)) as Scan);
  }

  /** One command, run from `mark` in the session of `files` for at most `ms` milliseconds. */
  run(
    files: string,
    mark: Mark,
    command: { text: string; from: number; line: number; bol: number },
    ms: number,
  ): { outcome: Outcome; mark: Mark } {
    if (this.#files !== files) this.start(files);
    return this.#call((a) => {
      const [outcome, after] = a.run(
        mark,
        command.text,
        command.from,
        command.line,
        command.bol,
        ms,
      );
      return { outcome: JSON.parse(outcome) as Outcome, mark: after };
    });
  }

  finish(mark: Mark): { ok: boolean; said: Said[] } {
    return this.#call((a) => JSON.parse(a.finish(mark)) as { ok: boolean; said: Said[] });
  }

  goals(mark: Mark): Proof | null {
    return this.#call((a) => JSON.parse(a.goals(mark)) as Proof | null);
  }

  /** What a name stands for: with `local`, first in the subgoal the next tactic works on. */
  describe(mark: Mark, name: string, local: boolean): { kind: string; text: string } | null {
    return this.#call(
      (a) => JSON.parse(a.describe(mark, name, local)) as { kind: string; text: string } | null,
    );
  }

  names(mark: Mark): [name: string, kind: string, detail: string][] {
    return this.#call(
      (a) => JSON.parse(a.names(mark)) as [name: string, kind: string, detail: string][],
    );
  }

  declares(command: string): [kind: string, name: string][] {
    return this.#call((a) => JSON.parse(a.declares(command)) as [kind: string, name: string][]);
  }

  theorems(mark: Mark, names: readonly string[]): [name: string, statement: string, how: string][] {
    return this.#call(
      (a) =>
        JSON.parse(a.theorems(mark, JSON.stringify(names))) as [
          name: string,
          statement: string,
          how: string,
        ][],
    );
  }
}
