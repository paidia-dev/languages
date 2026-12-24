/**
 * The checked text of each document: its commands, and the prover's state after each one that
 * was run. A changed text keeps what its unchanged first commands gave, so an edit costs only
 * what comes after it, and a step back costs nothing.
 *
 * A document is checked as Abella's own command checks a file: in order, up to the first
 * command that fails. No state is shared between documents: each command starts from the state
 * after the command before it, whatever the prover did meanwhile.
 */
import { Text } from "../text.ts";
import { type Engine, Fault, type Mark, type Outcome } from "./engine.ts";
import { lineName } from "./render.ts";

/** A command of a document. */
export interface Command {
  text: string;
  /** In UTF-16 units of the document. */
  start: number;
  end: number;
  /** In bytes, and the line from 1 with the byte where it starts: as the prover counts. */
  from: number;
  line: number;
  bol: number;
}

/** What a command gave. */
export interface Step {
  outcome: Outcome;
  /** The state after it; the state before it for a command that failed. */
  mark: Mark;
  /** The start of the prover the state belongs to. */
  generation: number;
  /** The time it had, in ms. */
  ms: number;
}

/** A file beside the document. */
export type File = [name: string, text: string];

/** How long the prover works before the worker looks at its messages, in ms. */
const SLICE = 40;

/** More than any command takes: the time is no bound. */
const UNBOUNDED = 2 ** 30;

const pause = () => new Promise<void>((resolve) => setTimeout(resolve));

export class Checked {
  readonly text: Text;
  readonly commands: Command[];
  /** Why the text after the commands is none: a comment left open, a full stop that is missing. */
  readonly rest: { message: string; start: number; end: number } | null;
  /** The files beside it, as the engine takes them. */
  readonly files: string;
  readonly #engine: Engine;
  /** The commands that were run, from the first on: all but the last succeeded. */
  readonly #steps: Step[] = [];
  #start: { mark: Mark; generation: number } | undefined;

  constructor(engine: Engine, text: string, files: string, earlier?: Checked) {
    this.#engine = engine;
    this.text = new Text(text);
    this.files = files;
    const { commands, error } = engine.scan(text);
    this.commands = commands.map(([from, to, line, bol]) => {
      const start = this.text.fromBytes(from);
      const end = this.text.fromBytes(to);
      return { text: text.slice(start, end), start, end, from, line, bol };
    });
    this.rest = error
      ? {
          message: error.message,
          start: this.text.fromBytes(error.from),
          end: this.text.fromBytes(error.to),
        }
      : null;
    if (earlier?.files !== files) return;
    this.#start = earlier.#start;
    // A place in a failure is the document's: only what succeeded is taken over.
    for (const [i, step] of earlier.#steps.entries()) {
      if (step.outcome.status !== "done") break;
      if (this.commands[i]?.text !== earlier.commands[i]?.text) break;
      this.#steps.push(step);
    }
  }

  /** The mark after the first `n` commands, if it belongs to the prover as it runs now. */
  #mark(n: number): Mark | undefined {
    const generation = this.#engine.generation;
    if (n > 0) {
      const step = this.#steps[n - 1];
      return step?.outcome.status === "done" && step.generation === generation
        ? step.mark
        : undefined;
    }
    if (this.#start?.generation !== generation)
      this.#start = { mark: this.#engine.start(this.files), generation };
    return this.#start.mark;
  }

  /**
   * What `use` reads from the state after the first `n` commands, which succeeded. A `Fault` if
   * the prover ends in the middle of it.
   */
  async at<T>(n: number, use: (mark: Mark) => T): Promise<T> {
    for (;;) {
      const { done } = await this.advance(n, { ms: UNBOUNDED });
      await this.#engine.ready();
      if (done < n) throw new Fault(this.#steps[done]?.outcome.message ?? "the prover stopped");
      // Another document may have made the prover start anew in between.
      const mark = this.#mark(n);
      if (mark === undefined) continue;
      try {
        return use(mark);
      } catch (error) {
        if (error instanceof Fault) await this.#engine.restart();
        throw error;
      }
    }
  }

  /**
   * Whether the step of command `i` stands for a try of `ms` milliseconds: one that succeeded in
   * an earlier start of the prover has no state now, and one that ran out of less time may
   * succeed; out of the same time too, when the machine is less busy (`retry`).
   */
  #stands(i: number, ms: number, retry: boolean): boolean {
    const step = this.#steps[i];
    if (!step) return false;
    if (step.outcome.status === "done") return step.generation === this.#engine.generation;
    return step.outcome.kind !== "time" || (step.ms >= ms && !retry);
  }

  /**
   * Runs the commands up to the `n`th, each for at most `ms` milliseconds, and stops at one that
   * fails or at `Quit`, which is then `last`. `running` is told of each command before it runs,
   * `ran` of each that has run, also earlier: from the first one again when the prover started
   * anew. When `stop` says so, it ends between two commands. With `retry` a command that ran out
   * of time before has it again. `done` is how many succeeded.
   */
  async advance(
    n: number,
    options: {
      ms: number;
      running?(index: number): void;
      ran?(index: number, outcome: Outcome): void;
      stop?(): boolean;
      retry?: boolean;
    },
  ): Promise<{ done: number; last?: Outcome }> {
    const engine = this.#engine;
    const end = Math.min(n, this.commands.length);
    let generation = engine.generation;
    let since = performance.now();
    let i = 0;
    while (i < end) {
      if (performance.now() - since > SLICE) {
        await pause();
        since = performance.now();
      }
      await engine.ready();
      if (options.stop?.()) break;
      if (engine.generation !== generation) {
        // The states made so far are gone.
        generation = engine.generation;
        i = 0;
      }
      if (!this.#stands(i, options.ms, options.retry ?? false)) {
        options.running?.(i);
        this.#steps[i] = await this.#run(i, options.ms);
      }
      const step = this.#steps[i] as Step;
      options.ran?.(i, step.outcome);
      if (step.outcome.status !== "done") return { done: i, last: step.outcome };
      i++;
    }
    return { done: i };
  }

  /** What command `i` gave, if it was run. */
  outcome(i: number): Outcome | undefined {
    return this.#steps[i]?.outcome;
  }

  async #run(i: number, ms: number): Promise<Step> {
    const engine = this.#engine;
    const generation = engine.generation;
    // The state before the command stands: the caller has just made it.
    const mark = this.#mark(i) as Mark;
    try {
      const ran = engine.run(this.files, mark, this.commands[i] as Command, ms);
      return { ...ran, generation, ms };
    } catch (error) {
      if (!(error instanceof Fault)) throw error;
      // The prover stopped in the middle: its state is worth nothing now.
      await engine.restart();
      const { kind, message } = error;
      return { outcome: { status: "failed", said: [], kind, message }, mark, generation, ms };
    }
  }
}

/** The documents that are open, the latest last: past the bound the oldest is forgotten. */
export class Documents {
  readonly #engine: Engine;
  readonly #checked = new Map<string, Checked>();
  readonly #most: number;

  constructor(engine: Engine, most = 24) {
    this.#engine = engine;
    this.#most = most;
  }

  /** `text`, with `files` beside it, as the document `uri` stands now. */
  open(uri: string, text: string, files: string): Checked {
    const earlier = this.#checked.get(uri);
    if (earlier && earlier.text.text === text && earlier.files === files) return earlier;
    const checked = new Checked(this.#engine, text, files, earlier);
    this.#checked.delete(uri);
    this.#checked.set(uri, checked);
    for (const old of this.#checked.keys()) {
      if (this.#checked.size <= this.#most) break;
      this.#checked.delete(old);
    }
    return checked;
  }
}

/** How often the host hears which command runs, in ms: it takes a hundred messages a second. */
const TELL = 20;

/** How a request goes through the commands: the time runs for each apart, until it is cancelled. */
export function stepping(
  ctx: { document: { firstLine: number }; signal: AbortSignal; step(name: string): void },
  checked: Checked,
  ms: number,
) {
  const { firstLine } = ctx.document;
  let told = Number.NEGATIVE_INFINITY;
  return {
    ms,
    stop: () => ctx.signal.aborted,
    running(index: number) {
      if (performance.now() - told < TELL) return;
      told = performance.now();
      const line = (checked.commands[index] as Checked["commands"][number]).line - 1;
      ctx.step(
        `${line < firstLine ? "a command in" : "the command at"} ${lineName(line, firstLine)}`,
      );
    },
  };
}
