/**
 * One solve of a script, which every output of the package shows a part of: Z3 gets the script
 * command by command, in a context of its own, and is asked for the model, the unsat core and the
 * proof right after each check-sat, while it has them. So the script is solved once however many
 * outputs the page shows, and an output placed alone has its part without the others.
 *
 *   run     what the script prints, each answer at its command, and its errors
 *   model   the values of each `sat`, as a table
 *   core    the names in each unsat core, with what they assert
 *   proof   the proof of each `unsat`
 *
 * With several check-sats, each of the last three says which one an item belongs to, and which have
 * none.
 *
 * Solves of several documents run side by side: one thread runs them all, so they take turns
 * (turns.ts) and tell the outputs that wait. A turn ends at the first pause past `TURN_MS`: there
 * is one after each command, and one before each question for a model, a core or a proof.
 *
 * An error does not end a script, as in Z3; the status is then `error`. A check-sat that takes too
 * long is stopped by Z3 itself (`LIMIT_MS`) and answers `unknown`; the host's limit, which restarts
 * the worker, applies to each command and is longer. A search that takes too much memory answers
 * `unknown` too (playground.cpp).
 */
import type { Item, Range } from "@paidia/protocol";
import { declaredNames } from "./analysis.ts";
import { type Answer, type Context, Ended, type Engine } from "./engine.ts";
import { LIMIT_MS, placeOf, whyUnknown, wording } from "./messages.ts";
import { type Cut, coreTable, modelTable, type ScriptName } from "./model.ts";
import { lineStarts, namedTerms, positionAt, rangeOf, read } from "./reader.ts";
import { turn } from "./turns.ts";

export const PARTS = ["run", "model", "core", "proof"] as const;
export type Part = (typeof PARTS)[number];
export type Status = "ok" | "error";

/** Who shows a part: gets its items and the name of the command that runs. */
export interface Reader {
  emit(items: Item[]): void;
  step(name: string): void;
}

const TABLE = "application/vnd.playground.table+json";

/** What a check-sat leaves behind: after which answer, and the option it needs. */
const LEFT = {
  model: { name: "model", after: "sat", option: undefined },
  core: { name: "unsat core", after: "unsat", option: ":produce-unsat-cores" },
  proof: { name: "proof", after: "unsat", option: ":produce-proofs" },
} as const;
type Left = keyof typeof LEFT;
const LEFTS = Object.keys(LEFT) as Left[];

const CHECK = /^check-sat/;
/** Commands that answer at once: what is printed before them waits for them. */
const QUICK = /^(assert|declare-.*|define-.*|echo|get-info|get-option|pop|push|set-.*)$/;
/** A longer proof is not shown: the page would draw it for minutes. */
const MAX_PROOF = 1 << 20;

/** How long a script runs commands before a message to the worker, or another script, has its turn. */
const TURN_MS = 50;
const WAITING = "waiting for another script";

/** The solves in progress, and when they last heard that they wait. */
const running = new Set<Solve>();
let told = Number.NEGATIVE_INFINITY;

const HIDDEN = "in the hidden lines before the code";
const note = (text: string, source?: Range): Item => ({
  kind: "text/plain",
  data: `${text}\n`,
  ...(source ? { source } : {}),
});
const printed = (stream: "stdout" | "stderr", text: string, source?: Range): Item => ({
  kind: "text/x-ansi",
  data: { stream, text },
  ...(source ? { source } : {}),
});
const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export class Solve {
  readonly text: string;
  readonly firstLine: number;
  /** The parts read so far: an output that asks again wants a new solve. */
  readonly taken = new Set<Part>();
  readonly #items: Record<Part, Item[]> = { run: [], model: [], core: [], proof: [] };
  readonly #readers = new Map<Reader, Part>();
  readonly #status: Promise<Status>;
  readonly #stop = new AbortController();
  /** What is printed and not sent yet. */
  #printed: Item[] = [];
  #step = "";

  constructor(engine: Engine, text: string, firstLine: number) {
    this.text = text;
    this.firstLine = firstLine;
    this.#status = this.#solve(engine);
  }

  get stopped(): boolean {
    return this.#stop.signal.aborted;
  }

  /** Ends the solve: at once if it waits, else before its next command. */
  stop(): void {
    running.delete(this);
    this.#stop.abort();
  }

  /** Gives `reader` the items of `part`, those there are and those to come; resolves at the end. */
  async read(part: Part, reader: Reader, signal: AbortSignal): Promise<Status> {
    this.taken.add(part);
    if (this.#step !== "") reader.step(this.#step);
    if (this.#items[part].length > 0) reader.emit(this.#items[part]);
    this.#readers.set(reader, part);
    const aborted = new Promise<Status>((resolve) => {
      signal.addEventListener("abort", () => {
        this.#readers.delete(reader);
        // Nobody waits for the rest.
        if (this.#readers.size === 0) this.stop();
        resolve("error");
      });
    });
    try {
      return await Promise.race([this.#status, aborted]);
    } finally {
      if (this.stopped && this.#readers.has(reader))
        reader.emit([
          part === "run"
            ? printed("stderr", "Stopped: the script runs again.\n")
            : note("Stopped: the script runs again."),
        ]);
      this.#readers.delete(reader);
    }
  }

  #emit(part: Part, items: Item[]): void {
    if (items.length === 0) return;
    this.#items[part] = this.#items[part].concat(items);
    for (const [reader, own] of this.#readers) if (own === part) reader.emit(items);
  }

  #flush(): void {
    this.#emit("run", this.#printed);
    this.#printed = [];
  }

  #tell(step: string): void {
    this.#step = step;
    for (const reader of this.#readers.keys()) reader.step(step);
  }

  /**
   * Names what begins. The host counts its limit from the last step an output heard of, so the
   * scripts that wait for this one hear of it too, at most once a second.
   */
  #begin(step: string): void {
    this.#tell(step);
    if (performance.now() - told < 1000) return;
    told = performance.now();
    for (const other of running) if (other !== this) other.#tell(WAITING);
  }

  async #solve(engine: Engine): Promise<Status> {
    if (running.size > 0) this.#step = WAITING;
    running.add(this);
    const work = this.#work(engine);
    const next = () => {
      const end = performance.now() + TURN_MS;
      let step = work.next();
      while (!step.done && performance.now() < end) step = work.next();
      this.#flush();
      return step;
    };
    try {
      for (;;) {
        const step = await turn(next, this.#stop.signal);
        if (!step) return "error";
        if (step.done) return step.value;
      }
    } finally {
      work.return("error");
      running.delete(this);
      this.#step = "";
    }
  }

  /** The solve, which another script or a message may interrupt at each `yield`. */
  *#work(engine: Engine): Generator<void, Status, void> {
    let context: Context | undefined;
    try {
      context = engine.open("run");
      return yield* this.#run(context);
    } catch (error) {
      if (!(error instanceof Ended)) throw error;
      // No context: the script did not begin.
      this.#emit("run", [printed("stderr", `(error "${error.message}; the script ends here")\n`)]);
      for (const part of LEFTS)
        this.#emit(part, [note(`No ${LEFT[part].name}: ${error.message}.`)]);
      return "error";
    } finally {
      context?.close();
    }
  }

  *#run(context: Context): Generator<void, Status, void> {
    const { text, firstLine } = this;
    const starts = lineStarts(text);
    const pieces = read(text);
    /** A place as the reader counts it, from the first line of their code. */
    const placed = (words: string, line: number, column = "") =>
      line < firstLine ? `${words}${HIDDEN}` : `${words}line ${line - firstLine + 1}${column}`;

    const print = (stream: "stdout" | "stderr", words: string, at: Range) =>
      this.#printed.push(printed(stream, words, at));
    let failed = false;

    // What the script names, from the commands Z3 took: the last one that uses a name. Z3 takes a
    // name again only once a `pop` or a `reset` ended the first use.
    const names: ScriptName[] = [];
    const terms = new Map<string, string>();

    const several = pieces.filter((piece) => CHECK.test(piece.name)).length > 1;
    const answers = new Set<string>();
    /** The parts with something to show, and the notes that wait for that in the others. */
    const shown = new Set<Left>();
    const lacking: Record<Left, Item[]> = { model: [], core: [], proof: [] };
    /** Asks Z3 for what the check-sat `named` left, and says where it left nothing. */
    const show = function* (this: Solve, named: string, answer: string, source: Range) {
      const enabled = LEFTS.filter((part) => part === "model" || context.enabled(part));
      let ended: Ended | undefined;
      for (const part of LEFTS) {
        const { name, after } = LEFT[part];
        if (answer !== after) {
          lacking[part].push(note(`${named}: ${answer}, no ${name}`, source));
          continue;
        }
        if (!enabled.includes(part)) continue;
        yield;
        this.#begin(`the ${name} of ${named}`);
        let items: Item[] = [];
        try {
          items = left[part](context, source, names, terms);
        } catch (error) {
          items = [note(`The ${name} cannot be shown: ${reasonOf(error)}.`, source)];
          if (error instanceof Ended) ended = error;
        }
        if (several) items = [...lacking[part], note(`${named}: ${answer}`, source), ...items];
        lacking[part] = [];
        shown.add(part);
        this.#emit(part, items);
      }
      if (ended) throw ended;
    }.bind(this);

    for (const piece of pieces) {
      yield;
      if (!QUICK.test(piece.name)) this.#flush();
      const source = rangeOf(starts, piece);
      const { line } = source.start;
      const named = placed(`${piece.name || "the text"} ${line < firstLine ? "" : "at "}`, line);
      this.#begin(named);

      const began = performance.now();
      let elapsed = 0;
      let answer: Answer = { text: "", messages: [] };
      let ended = false;
      try {
        answer = context.evaluate(text.slice(piece.start, piece.end), LIMIT_MS);
        elapsed = performance.now() - began;
        if (answer.text !== "") print("stdout", answer.text, source);
        const result = CHECK.test(piece.name)
          ? /^(sat|unsat|unknown)$/m.exec(answer.text)?.[1]
          : undefined;
        // Z3 writes some errors among its answers, as `eval` does.
        if (piece.name !== "echo" && /^\(error "/m.test(answer.text)) failed = true;
        // `simplify`, stopped by the timer, prints what it has and does not say so.
        if (!result && elapsed >= LIMIT_MS && answer.messages.length === 0)
          answer.messages.push({ severity: 1, text: "timeout" });
        if (!answer.messages.some((message) => message.severity === 1)) {
          const defined = !piece.name.startsWith("declare-");
          for (const { text: name } of declaredNames(piece)) {
            names.push({ name, defined });
            terms.delete(name);
          }
          for (const { name, term } of namedTerms(piece.node))
            terms.set(name.text, text.slice(term.start, term.end).replace(/\s+/g, " "));
        }
        if (result) {
          answers.add(result);
          if (result === "unknown")
            print("stdout", `; ${whyUnknown(context.reason(), elapsed, LIMIT_MS)}\n`, source);
          // The answer first: a table may take long, or fail.
          this.#flush();
          yield* show(named, result, source);
        }
      } catch (error) {
        if (!(error instanceof Ended)) throw error;
        answer = {
          text: "",
          messages: [{ severity: 1, text: `${error.message}; the script ends here` }],
        };
        ended = true;
      }

      for (const message of answer.messages) {
        const span = placeOf(text, piece, message.place);
        const at = positionAt(starts, span.start);
        const where = placed("", at.line, ` column ${at.character + 1}`);
        const words = wording(message.text, elapsed, LIMIT_MS);
        if (message.severity === 1) failed = true;
        print(
          "stderr",
          message.severity === 1
            ? `(error "${where}: ${words}")\n`
            : `WARNING: ${message.place ? `${where}: ` : ""}${words}\n`,
          rangeOf(starts, span),
        );
      }
      if (ended || (piece.name === "exit" && answer.messages.length === 0)) break;
    }
    this.#flush();
    for (const part of LEFTS) {
      if (shown.has(part)) this.#emit(part, lacking[part]);
      else this.#emit(part, [note(whyNone(part, answers, pieces))]);
    }
    return failed ? "error" : "ok";
  }
}

/** Why a part is empty, and what to write to have it. */
function whyNone(part: Left, answers: ReadonlySet<string>, pieces: { name: string }[]): string {
  const { name, after, option } = LEFT[part];
  if (option && answers.has(after))
    return `No ${name}: write (set-option ${option} true) at the start of the script.`;
  if (answers.size > 0) return `No ${name}: no check-sat answered ${after}.`;
  return pieces.some((piece) => CHECK.test(piece.name))
    ? `No ${name}: no check-sat gave an answer.`
    : `No ${name}: the script has no check-sat.`;
}

/** A table, and how many rows it leaves out. */
const tableItems = ({ table, missing }: Cut, source: Range): Item[] => [
  { kind: TABLE, data: table, source },
  ...(missing > 0
    ? [note(`${missing} more ${missing === 1 ? "row is" : "rows are"} not shown.`, source)]
    : []),
];

/** Asks for `command`; what Z3 says instead of answering is thrown. */
function ask(context: Context, command: string): string {
  const began = performance.now();
  const { text, messages } = context.evaluate(command, LIMIT_MS);
  const refused = messages.find((message) => message.severity === 1);
  if (refused) throw new Error(wording(refused.text, performance.now() - began, LIMIT_MS));
  return text;
}

/** The items of each part, right after its check-sat. */
const left: Record<
  Left,
  (
    context: Context,
    source: Range,
    names: ScriptName[],
    terms: ReadonlyMap<string, string>,
  ) => Item[]
> = {
  model(context, source, names) {
    const cut = modelTable(
      ask(context, "(get-model)"),
      names,
      (terms) => context.evaluate(`(get-value (${terms.join(" ")}))`, LIMIT_MS).text,
    );
    return cut
      ? tableItems(cut, source)
      : [note("The model is empty: nothing needs a value.", source)];
  },

  core(context, source, _names, terms) {
    const cut = coreTable(ask(context, "(get-unsat-core)"), terms);
    return cut
      ? tableItems(cut, source)
      : [
          note(
            "The core is empty: no assertion in it has a name. Write (assert (! term :named name)).",
            source,
          ),
        ];
  },

  proof(context, source) {
    const text = ask(context, "(get-proof)").trimEnd();
    return text.length > MAX_PROOF
      ? [
          note(
            `The proof has ${text.length} characters, too long to show here. (get-proof) prints it.`,
            source,
          ),
        ]
      : [
          {
            kind: "application/vnd.playground.code+json",
            data: { language: "smtlib", text },
            source,
          },
        ];
  },
};
