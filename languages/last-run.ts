/**
 * The last run of each document, for outputs that show what it left: registers, memory. The host
 * asks for them after `run`, unless the reader stopped that. Asked again, or alone, such an output
 * runs the program itself, on what the last run was given. That is kept from the run's start, apart
 * from what it leaves: also a program that was stopped before it read its input had some.
 */
import type { ProduceContext } from "@paidia/worker";

/** Of so many documents what the last run left is kept. */
const MAX_KEPT = 4;

/** What a run is given beside the program. */
export interface Given {
  argv: string[];
  /** The whole text of the page's field, or the lines that the reader has typed so far. */
  input: string[];
}

/** The next line of the input, without its line feed; null at the end. */
export type Read = () => Promise<string | null>;

/** Gives the lines of `input`, then those of `more`, which it adds to them. */
function reader(input: string[], more: Read): Read {
  let next = 0;
  return async () => {
    if (next === input.length) {
      const line = await more();
      if (line === null) return null;
      input.push(line);
    }
    return input[next++] ?? null;
  };
}

/** `L` is what a run leaves. */
export class LastRuns<L> {
  /** Both by the document's URI. */
  readonly #given = new Map<string, Given & { text: string }>();
  readonly #left = new Map<string, { left: L; shown: Set<string> }>();

  /** A new run of the document: what an older one leaves, also if it ends later, is forgotten. */
  async #begin(context: ProduceContext) {
    const { uri, text } = context.document;
    const given = { text, argv: context.argv ?? [], input: [] as string[] };
    this.#given.set(uri, given);
    this.#left.delete(uri);
    // The page's text is there at once.
    if (context.stdin)
      for (let line = await context.input(); line !== null; line = await context.input())
        given.input.push(line);
    return given;
  }

  /** What the last run of this text was given; else what the page has now. */
  async #last(context: ProduceContext) {
    const last = this.#given.get(context.document.uri);
    return last?.text === context.document.text ? last : await this.#begin(context);
  }

  #keep(uri: string, left: L) {
    const kept = { left, shown: new Set<string>() };
    // The newest last.
    this.#left.delete(uri);
    this.#left.set(uri, kept);
    for (const old of [...this.#left.keys()].slice(0, -MAX_KEPT)) this.#left.delete(old);
    return kept;
  }

  /** The reader's run. `execute` gives its answer, and what it leaves: nothing after a Stop. */
  async run<A>(
    context: ProduceContext,
    execute: (given: Given, read: Read) => Promise<{ answer: A; left?: L }>,
  ): Promise<A> {
    const { uri } = context.document;
    const given = await this.#begin(context);
    const { answer, left } = await execute(
      given,
      reader(given.input, () => context.input()),
    );
    if (left !== undefined && this.#given.get(uri) === given) this.#keep(uri, left);
    return answer;
  }

  /** The program run again on what the last run was given, for an output that watches it run. */
  async again<A>(
    context: ProduceContext,
    execute: (given: Given, read: Read) => Promise<A>,
  ): Promise<A> {
    const given = await this.#last(context);
    return execute(
      given,
      reader(given.input, async () => null),
    );
  }

  /** What the last run left, if `output` has not shown it; else what `execute` leaves. */
  async after(
    output: string,
    context: ProduceContext,
    execute: (given: Given, read: Read) => Promise<{ left?: L }>,
  ): Promise<L | undefined> {
    const { uri } = context.document;
    const given = await this.#last(context);
    const kept = this.#left.get(uri);
    if (kept && !kept.shown.has(output)) {
      kept.shown.add(output);
      return kept.left;
    }
    const { left } = await execute(
      given,
      reader(given.input, async () => null),
    );
    // The reader's own run may have begun or ended meanwhile, and leaves its own.
    if (left !== undefined && this.#given.get(uri) === given && this.#left.get(uri) === kept)
      this.#keep(uri, left).shown.add(output);
    return left;
  }
}
