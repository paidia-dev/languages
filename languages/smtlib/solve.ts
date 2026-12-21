/**
 * One solve of a script, which every output of the package shows a part of: Z3 gets the script
 * command by command, in a fresh context, and is asked for the model, the unsat core and the proof
 * right after each check-sat, while it has them. So the script is solved once however many
 * outputs the page shows, and an output placed alone has its part without the others.
 *
 *   run     what the script prints, each answer at its command, and its errors
 *   model   the values of each `sat`, as a table
 *   core    the names in each unsat core, with what they assert
 *   proof   the proof of each `unsat`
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
import { coreTable, modelTable } from "./model.ts";
import { lineStarts, type Piece, positionAt, rangeOf, read } from "./reader.ts";

export const PARTS = ["run", "model", "core", "proof"] as const;
export type Part = (typeof PARTS)[number];
export type Status = "ok" | "error";

/** Who shows a part: gets its items and the name of the command that runs. */
export interface Reader {
  emit(items: Item[]): void;
  step(name: string): void;
}

const TABLE = "application/vnd.playground.table+json";

/** Commands that answer at once: what is printed before them waits for them. */
const QUICK = /^(assert|declare-.*|define-.*|echo|get-info|get-option|pop|push|set-.*)$/;
/** A longer proof is not shown: the page would draw it for minutes. */
const MAX_PROOF = 1 << 20;

const pause = () => new Promise((resolve) => setTimeout(resolve));

export class Solve {
  readonly text: string;
  /** The parts read so far: an output that asks again wants a new solve. */
  readonly taken = new Set<Part>();
  readonly #firstLine: number;
  readonly #items: Record<Part, Item[]> = { run: [], model: [], core: [], proof: [] };
  readonly #readers = new Map<Reader, Part>();
  readonly #status: Promise<Status>;
  #step = "";
  #stopped = false;

  constructor(engine: Engine, text: string, firstLine: number) {
    this.text = text;
    this.#firstLine = firstLine;
    this.#status = this.#solve(engine);
  }

  get stopped(): boolean {
    return this.#stopped;
  }

  stop(): void {
    this.#stopped = true;
  }

  /** Gives `reader` the items of `part`, those there are and those to come; resolves at the end. */
  async read(part: Part, reader: Reader, signal: AbortSignal): Promise<Status> {
    this.taken.add(part);
    if (this.#step !== "") reader.step(this.#step);
    if (this.#items[part].length > 0) reader.emit(this.#items[part]);
    this.#readers.set(reader, part);
    signal.addEventListener("abort", () => {
      this.#readers.delete(reader);
      // Nobody waits for the rest.
      if (this.#readers.size === 0) this.stop();
    });
    try {
      return await this.#status;
    } finally {
      this.#readers.delete(reader);
    }
  }

  #emit(part: Part, items: Item[]): void {
    if (items.length === 0) return;
    this.#items[part].push(...items);
    for (const [reader, own] of this.#readers) if (own === part) reader.emit(items);
  }

  async #solve(engine: Engine): Promise<Status> {
    const { text } = this;
    const starts = lineStarts(text);
    const pieces = read(text);
    const seen = { check: 0, sat: 0, unsat: 0, core: false, proof: false };
    let failed = false;
    let waiting: Item[] = [];
    const flush = () => {
      this.#emit("run", waiting);
      waiting = [];
    };
    // Who asked for the solve starts to read it first.
    await Promise.resolve();
    const context = engine.open("run");
    // A message to the worker reaches it only between commands.
    let paused = performance.now();

    for (const [i, piece] of pieces.entries()) {
      if (performance.now() - paused > 50) {
        flush();
        await pause();
        paused = performance.now();
        if (this.#stopped) return "error";
      }
      if (!QUICK.test(piece.name)) flush();
      const source = rangeOf(starts, piece);
      const print = (stream: "stdout" | "stderr", printed: string, at = source) =>
        waiting.push({ kind: "text/x-ansi", data: { stream, text: printed }, source: at });
      this.#step = `${piece.name || "the text"} at line ${source.start.line - this.#firstLine + 1}`;
      for (const reader of this.#readers.keys()) reader.step(this.#step);

      const began = performance.now();
      let answer: Answer = { text: "", messages: [] };
      let ended = false;
      try {
        answer = context.evaluate(text.slice(piece.start, piece.end), LIMIT_MS);
        const elapsed = performance.now() - began;
        if (answer.text !== "") print("stdout", answer.text);
        const result = /^check-sat/.test(piece.name)
          ? /^(sat|unsat|unknown)$/m.exec(answer.text)?.[1]
          : undefined;
        // Z3 writes some errors among its answers, as `eval` does.
        if (piece.name !== "echo" && /^\(error "/m.test(answer.text)) failed = true;
        // `simplify`, stopped by the timer, prints what it has and does not say so.
        if (!result && elapsed >= LIMIT_MS && answer.messages.length === 0)
          answer.messages.push({ severity: 1, text: "timeout" });
        if (result) seen.check++;
        if (result === "unknown")
          print("stdout", `; ${whyUnknown(context.reason(), elapsed, LIMIT_MS)}\n`);
        if (result === "sat") {
          seen.sat++;
          this.#emit("model", modelOf(context, pieces.slice(0, i + 1), source));
        }
        if (result === "unsat") {
          seen.unsat++;
          seen.core ||= context.enabled("core");
          seen.proof ||= context.enabled("proof");
          this.#emit("core", coreOf(context, text, pieces.slice(0, i + 1), source));
          this.#emit("proof", proofOf(context, source));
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
        const words = wording(message.text, LIMIT_MS);
        const { line, character } = positionAt(starts, span.start);
        if (message.severity === 1) failed = true;
        print(
          "stderr",
          message.severity === 1
            ? `(error "line ${line - this.#firstLine + 1} column ${character + 1}: ${words}")\n`
            : `WARNING: ${words}\n`,
          rangeOf(starts, span),
        );
      }
      if (ended || (piece.name === "exit" && answer.messages.length === 0)) break;
    }
    flush();
    for (const [part, why] of Object.entries(missing(seen)) as [Part, string | undefined][])
      if (why) this.#emit(part, [{ kind: "text/plain", data: why }]);
    this.#step = "";
    return failed ? "error" : "ok";
  }
}

/** Why a part is empty, and what to write to have it. */
function missing(seen: {
  check: number;
  sat: number;
  unsat: number;
  core: boolean;
  proof: boolean;
}): Partial<Record<Part, string>> {
  const none = (result: string, what: string) =>
    seen.check === 0
      ? `No ${what}: the script has no check-sat.`
      : `No ${what}: no check-sat answered ${result}.`;
  const unset = (what: string, option: string) =>
    `No ${what}: write (set-option ${option} true) at the start of the script.`;
  return {
    ...(seen.sat === 0 ? { model: none("sat", "model") } : {}),
    ...(seen.unsat === 0
      ? { core: none("unsat", "unsat core"), proof: none("unsat", "proof") }
      : {
          ...(seen.core ? {} : { core: unset("unsat core", ":produce-unsat-cores") }),
          ...(seen.proof ? {} : { proof: unset("proof", ":produce-proofs") }),
        }),
  };
}

function modelOf(context: Context, pieces: Piece[], source: Range): Item[] {
  const { text, messages } = context.evaluate("(get-model)", LIMIT_MS);
  if (messages.length > 0)
    return [{ kind: "text/plain", data: wording(messages[0]?.text ?? "", LIMIT_MS), source }];
  const script = pieces.flatMap((piece) =>
    declaredNames(piece).map((atom) => ({
      name: atom.text,
      // A definition, or a term with a name.
      defined: !piece.name.startsWith("declare-"),
    })),
  );
  const table = modelTable(
    text,
    script,
    (terms) => context.evaluate(`(get-value (${terms.join(" ")}))`, LIMIT_MS).text,
  );
  return table
    ? [{ kind: TABLE, data: table, source }]
    : [{ kind: "text/plain", data: "The model is empty: nothing needs a value.", source }];
}

function coreOf(context: Context, text: string, pieces: Piece[], source: Range): Item[] {
  if (!context.enabled("core")) return [];
  const { text: core } = context.evaluate("(get-unsat-core)", LIMIT_MS);
  const table = coreTable(core, text, pieces);
  return table
    ? [{ kind: TABLE, data: table, source }]
    : [
        {
          kind: "text/plain",
          data: "The core is empty: no assertion in it has a name. Write (assert (! term :named name)).",
          source,
        },
      ];
}

function proofOf(context: Context, source: Range): Item[] {
  if (!context.enabled("proof")) return [];
  const { text } = context.evaluate("(get-proof)", LIMIT_MS);
  if (text.length > MAX_PROOF)
    return [
      {
        kind: "text/plain",
        data: `The proof has ${text.length} characters, too long to show here. (get-proof) prints it.`,
        source,
      },
    ];
  return [
    {
      kind: "application/vnd.playground.code+json",
      data: { language: "smtlib", text: text.trimEnd() },
      source,
    },
  ];
}
