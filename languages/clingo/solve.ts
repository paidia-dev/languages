/**
 * One run of clingo, which four outputs show: what the command prints, its answer sets as tables,
 * the way of an optimisation to its best answer set, and the statistics of the search. The command
 * runs in a worker of its own (../command.ts); beside its text it reports each answer set as data
 * (playground.cpp).
 *
 * A run ends after `LIMIT_SECONDS`, or the reader's `--time-limit`. clingo then stops as on its own
 * command line, with its summary; if it does not come to that (it is still grounding, or in one
 * long step), the worker is ended and this file says what was found.
 */
import type { Item } from "@paidia/protocol";
import { type FollowWithin, type Job, launchWithin, type Said } from "../command.ts";
import { printer } from "../print.ts";
import type { Sink, Start } from "../shared-run.ts";
import {
  type Cell,
  cell,
  code,
  count,
  grouped,
  MAX_ROWS,
  note,
  printed,
  shortened,
  table,
} from "../show.ts";
import { compareTerms, readAtom } from "./atoms.ts";
import { countLines, PROGRAM, readMessages } from "./messages.ts";

export const PARTS = ["run", "answers", "optimisation", "statistics"] as const;
export type Part = (typeof PARTS)[number];

/** How long a run may take, unless the reader's arguments say otherwise. */
export const LIMIT_SECONDS = 60;
/** How long clingo has to end by itself after its limit. */
const GRACE_MS = 3000;
/** How often a table that grows is drawn again. */
const REDRAW_MS = 500;
/** More predicates than this share a column. */
const MAX_COLUMNS = 8;
/** Characters of a cell, and of a table: the page would draw more for long. */
const MAX_CELL = 2000;
const MAX_CHARACTERS = 1 << 21;
/** Characters the first output prints. An answer set may be longer than all others together. */
const MAX_PRINTED = 24 << 20;
/** A longer ground program is cut. */
const MAX_GROUND = 1 << 19;

/** What a run needs: the module and the worker's script. */
export interface Engine {
  module: WebAssembly.Module;
  script: string;
}

export interface Input {
  text: string;
  firstLine: number;
  stdin: string;
  argv: string[];
}

/** What playground.cpp reports. */
type Report =
  | {
      type: "answer";
      ms: number;
      step: number;
      number: number;
      of?: "brave" | "cautious";
      optimal?: boolean;
      costs?: string[];
      priorities?: string[];
      atoms?: string[];
    }
  | { type: "bound"; ms: number; step: number; level: number; bound: string }
  | { type: "cut"; printed: number }
  | { type: "limit"; seconds: number }
  | { type: "channel"; name?: "statistics" }
  | {
      type: "end";
      answers: string;
      result: "sat" | "unsat" | "unknown";
      complete?: boolean;
      optimum?: boolean;
      interrupted?: boolean;
    };
type Answer = Extract<Report, { type: "answer" }>;
type End = Extract<Report, { type: "end" }>;

/** Atoms in one cell, as many as fit. */
function cut(atoms: string[]): string {
  const all = atoms.join(" ");
  return all.length > MAX_CELL
    ? `${shortened(all, MAX_CELL)} (${count(atoms.length, "atom")})`
    : all;
}
const seconds = (n: number) => `${n} second${n === 1 ? "" : "s"}`;

/** The command's arguments: the document, the reader's input as a second file, their options. */
export function argumentsOf({ stdin, argv }: Input): string[] {
  return [
    PROGRAM,
    ...(stdin.trim() !== "" && !argv.includes("-") ? ["-"] : []),
    ...(argv.some((arg) => arg.startsWith("--time")) ? [] : [`--time-limit=${LIMIT_SECONDS}`]),
    ...argv,
  ];
}

/** clingo's exit status of a program with an error, or a run that broke. */
const failure = (status: number) => status >= 128 || (status & 64) !== 0 || status === 33;

/** Starts clingo and follows it, with its limit in time, which a report of its own confirms. */
function command(
  { module, script }: Engine,
  input: Input,
  argv: string[],
  follow: Omit<FollowWithin, "late"> & { late(seconds: number): void },
): () => void {
  let limit = LIMIT_SECONDS;
  const wait = (s: number) => (s > 0 ? s * 1000 + GRACE_MS : 0);
  const job: Job = {
    module,
    argv,
    files: { [`/${PROGRAM}`]: input.text },
    stdin: input.stdin,
  };
  const run = launchWithin(script, job, wait(limit), {
    ...follow,
    said: (all) => {
      for (const said of all) {
        const report = "event" in said ? (said.event as Report) : undefined;
        if (report?.type !== "limit") continue;
        limit = report.seconds;
        run.within(wait(limit));
      }
      follow.said(all);
    },
    late: () => follow.late(limit),
  });
  return run.end;
}

/** The marks of clingo's errors and warnings for the editor. */
function marks(messages: string, source: string): Item[] {
  const data = readMessages(messages, source)
    .filter((message) => message.severity !== "info")
    .map(({ severity, text, range }) => ({
      range,
      severity: severity === "error" ? 1 : 2,
      source: "clingo",
      message: text,
    }));
  return data.length > 0 ? [{ kind: "application/vnd.playground.diagnostics+json", data }] : [];
}

export function solve(engine: Engine, input: Input): Start<Part> {
  return (sink) => {
    const { print, flush } = printer((items) => sink.emit("run", items));
    let pending: ReturnType<typeof setTimeout> | undefined;
    let room = MAX_PRINTED;
    const say = (stream: "stdout" | "stderr", text: string) => {
      if (room <= 0) return;
      print(stream, text.slice(0, room));
      room -= text.length;
      if (room <= 0)
        print("stderr", `\n${grouped(MAX_PRINTED)} characters are printed; the rest is not.\n`);
      // What the printer keeps for the next line goes out if none comes.
      pending ??= setTimeout(() => {
        pending = undefined;
        flush();
      }, 50);
    };
    const settle = () => {
      clearTimeout(pending);
      pending = undefined;
      flush();
    };
    const found = new Found(sink);
    let messages = "";
    let statistics = "";
    let channel = "";

    function hear(said: Said): void {
      if ("stream" in said) {
        if (channel === "statistics") statistics += said.text;
        else if (said.stream === "stderr") {
          messages += said.text;
          say("stderr", countLines(said.text, input.firstLine));
        } else say("stdout", said.text);
        return;
      }
      const report = said.event as Report;
      if (report.type === "channel") channel = report.name ?? "";
      else if (report.type === "cut") {
        say(
          "stderr",
          `The first ${count(report.printed, "answer set")} are printed; the others are counted, and the last one is printed at the end.\n`,
        );
      } else if (report.type !== "limit") found.add(report);
    }

    sink.step("solving");
    return conclude(
      command(engine, input, argumentsOf(input), {
        said: (all) => {
          for (const said of all) hear(said);
        },
        alive: () => sink.step("solving"),
        ended: (status) => {
          settle();
          const failed = failure(status);
          // clingo prints its statistics after an error too: all are 0 if it solved nothing.
          if (failed && !found.any) statistics = "";
          sink.emit("run", marks(messages, input.text));
          finish(failed ? "clingo found an error, which the first output shows" : undefined);
          sink.end(failed ? "error" : "ok");
        },
        failed: (why) => {
          settle();
          sink.emit("run", [printed(`clingo broke down: ${why}.\n`)]);
          finish(`clingo broke down: ${why}`);
          sink.end("error");
        },
        late: (limit) => {
          settle();
          const why = `stopped after ${seconds(limit)}`;
          sink.emit("run", [printed(`${found.late(limit)}\n`)]);
          finish(why);
          sink.end("ok");
        },
      }),
    );

    function finish(why: string | undefined): void {
      found.finish(why);
      sink.emit("statistics", [
        statistics.trim() !== ""
          ? { kind: "text/plain", data: `${statistics.trim()}\n` }
          : note(`No statistics: ${why ?? "clingo solved nothing"}.`),
      ]);
    }
    /** What the reader's Stop does: the outputs that ask next show what there is. */
    function conclude(stop: () => void): () => void {
      return () => {
        stop();
        settle();
        finish("the run was stopped");
      };
    }
  };
}

/** The answer sets of a run, as they come. */
class Found {
  readonly #sink: Sink<Part>;
  #answers: Answer[] = [];
  /** The last one that came whole. */
  #last: Answer | undefined;
  #total = 0;
  #way: Cell[][] = [];
  #wayTotal = 0;
  #levels: string[] = [];
  #steps = 1;
  #end: End | undefined;
  /** Rows in the last table. */
  #shown = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(sink: Sink<Part>) {
    this.#sink = sink;
  }

  /** Whether there was an answer set. */
  get any(): boolean {
    return this.#total > 0;
  }

  add(report: Extract<Report, { type: "answer" | "bound" | "end" }>): void {
    if (report.type === "end") {
      this.#end = report;
      return;
    }
    this.#steps = Math.max(this.#steps, report.step);
    const time = Math.round(report.ms) / 1000;
    if (report.type === "answer") {
      this.#total++;
      if (report.atoms) this.#last = report;
      if (this.#answers.length < MAX_ROWS) this.#answers.push(report);
      // The last row is the best one: it stays when there are too many.
      else if (report.costs || report.of) this.#answers[MAX_ROWS - 1] = report;
      if (report.costs) {
        this.#levels = report.priorities ?? report.costs.map((_, i) => String(i + 1));
        this.#wayRow([time, report.number, ...report.costs.map(cell), null]);
      }
    } else {
      const at = this.#levels.length > 1 ? ` at priority ${this.#levels[report.level] ?? "?"}` : "";
      this.#wayRow([time, null, ...this.#levels.map(() => null), `at least ${report.bound}${at}`]);
    }
    this.#timer ??= setTimeout(() => {
      this.#timer = undefined;
      this.#draw();
    }, REDRAW_MS);
  }

  #wayRow(row: Cell[]): void {
    this.#wayTotal++;
    if (this.#way.length >= MAX_ROWS) this.#way.pop();
    this.#way.push(row);
  }

  #draw(): void {
    if (this.#answers.length > 0) this.#sink.emit("answers", [this.#table()]);
    if (this.#levels.length > 0) this.#sink.emit("optimisation", [this.#wayTable()]);
  }

  /** One row for each answer set: its cost, and the atoms of each predicate in a column. */
  #table(): Item {
    let characters = 0;
    const rows = this.#answers.filter(({ atoms }) => {
      if (!atoms || characters > MAX_CHARACTERS) return false;
      for (const atom of atoms) characters += atom.length;
      return true;
    });
    this.#shown = rows.length;
    const signatures = new Set<string>();
    const parts = rows.map((answer) => {
      const cells = new Map<string, string[]>();
      for (const atom of answer.atoms ?? []) {
        const { signature } = readAtom(atom);
        signatures.add(signature);
        const own = cells.get(signature);
        if (own) own.push(atom);
        else cells.set(signature, [atom]);
      }
      return cells;
    });
    const own = signatures.size <= MAX_COLUMNS ? [...signatures].sort() : undefined;
    const several = this.#steps > 1;
    return table(
      [
        ...(several ? ["Call"] : []),
        "Answer",
        ...(rows[0]?.costs ? ["Cost"] : []),
        ...(own ? own.map((signature) => signature || "Terms") : ["Atoms"]),
      ],
      rows.map((answer, i) => [
        ...(several ? [answer.step] : []),
        answer.number,
        ...(answer.costs
          ? [answer.costs.length === 1 ? cell(answer.costs[0] ?? "") : answer.costs.join(" ")]
          : []),
        ...(own
          ? own.map((signature) => cut(parts[i]?.get(signature) ?? []))
          : [cut(answer.atoms ?? [])]),
      ]),
      "answers",
    );
  }

  #wayTable(): Item {
    const cost =
      this.#levels.length === 1
        ? ["Cost"]
        : this.#levels.map((level) => `Cost at priority ${level}`);
    return table(["Seconds", "Answer", ...cost, "Bound"], this.#way, "way");
  }

  /** What is said when the limit ended the worker before clingo could. */
  late(limit: number): string {
    const stopped = `Stopped after ${seconds(limit)}`;
    if (this.#total === 0)
      return `${stopped}, with no answer set found: the program may have one, or none.`;
    return this.#levels.length > 0
      ? `${stopped}. The best answer set found so far is the last one; it is not proven to be the best.`
      : `${stopped}, with ${count(this.#total, "answer set")} found; there may be more.`;
  }

  /** The last tables, and what is known of the whole. `why`: what ended the run early. */
  finish(why: string | undefined): void {
    clearTimeout(this.#timer);
    this.#draw();
    this.#sink.emit("answers", this.#conclusion(why));
    this.#sink.emit("optimisation", this.#best(why));
  }

  #conclusion(why: string | undefined): Item[] {
    const end = this.#end;
    if (this.#total === 0) {
      if (end?.result === "unsat") return [note("No answer set: the program is unsatisfiable.")];
      const reason = why ?? (end?.interrupted ? "the search was stopped" : "nothing was solved");
      return [note(`No answer set to show: ${reason}.`)];
    }
    const items: Item[] = [];
    const last = this.#last;
    const consequences = last?.of;
    const sets = count(this.#total, consequences ? "step" : "answer set");
    const shown = this.#shown;
    const optimising = this.#levels.length > 0;
    let text = "";
    if (consequences)
      text = end?.complete
        ? `The last row has the ${consequences} consequences.`
        : `The last row is as far as the ${consequences} consequences were known: ${why ?? "the search was stopped"}.`;
    else if (optimising)
      text = end?.optimum
        ? "The last answer set is optimal."
        : `The last answer set is the best found, not proven optimal${why || end?.interrupted ? `: ${why ?? "the search was stopped"}` : ""}.`;
    else if (end?.complete) text = `${sets}: all there are.`;
    else if (why || end?.interrupted)
      text = `${sets} found, and there may be more: ${why ?? "the search was stopped"}.`;
    else text = `${sets}. There may be more: the argument 0 asks for all.`;
    if (this.#total > shown)
      text +=
        optimising || consequences
          ? ` The table has the first ${grouped(shown - 1)} and the last of ${grouped(this.#total)}.`
          : ` The table has the first ${grouped(shown)} of ${grouped(this.#total)}.`;
    items.push(note(text));
    if (last && (this.#total === 1 || optimising || consequences)) items.push(...relations(last));
    return items;
  }

  #best(why: string | undefined): Item[] {
    if (this.#levels.length === 0)
      return [
        note(
          this.#total === 0 && (why || this.#end?.result !== "sat")
            ? `Nothing to show: ${why ?? "the program has no answer set"}.`
            : "Nothing to optimise: the program has no #minimize, #maximize or weak constraint.",
        ),
      ];
    const text = this.#end?.optimum
      ? "The last cost is proven to be the best."
      : `The last cost is the best found, not proven to be the best: ${why ?? "the search was stopped or was not asked for a proof"}.`;
    const left = this.#wayTotal - this.#way.length;
    const negative = this.#last?.costs?.some((cost) => cost.startsWith("-"));
    return [
      note(
        [
          text,
          ...(negative ? ["What #maximize adds counts as negative."] : []),
          ...(left > 0 ? [`${count(left, "row")} before the last one are not shown.`] : []),
        ].join(" "),
      ),
    ];
  }
}

/** One answer set as relations: a table for each predicate, a column for each argument. */
function relations({ number, atoms = [] }: Answer): Item[] {
  const predicates = new Map<string, string[][]>();
  const plain: string[] = [];
  for (const atom of atoms) {
    const { signature, args } = readAtom(atom);
    if (args.length === 0 || signature === "") plain.push(atom);
    else predicates.set(signature, [...(predicates.get(signature) ?? []), args]);
  }
  if (atoms.length === 0)
    return [note(`Answer ${number} is empty: no atom is true, or none is shown.`)];
  const items = [note(`Answer ${number}${plain.length > 0 ? `: ${cut(plain)}` : ""}`)];
  for (const [signature, rows] of [...predicates].sort(([a], [b]) => (a < b ? -1 : 1))) {
    rows.sort((a, b) => {
      for (let i = 0; i < a.length; i++) {
        const order = compareTerms(a[i] ?? "", b[i] ?? "");
        if (order !== 0) return order;
      }
      return 0;
    });
    const name = signature.slice(0, signature.lastIndexOf("/"));
    items.push(
      table(
        (rows[0] ?? []).map((_, i) => `${name} ${i + 1}`),
        rows.slice(0, MAX_ROWS).map((row) => row.map((term) => cell(shortened(term, MAX_CELL)))),
      ),
    );
    if (rows.length > MAX_ROWS)
      items.push(note(`${count(rows.length - MAX_ROWS, "more atom")} of ${signature} not shown.`));
  }
  return items;
}

/** The ground program, as `clingo --text` prints it. */
export function ground(engine: Engine, input: Input): Start<"ground"> {
  return (sink) => {
    let text = "";
    let messages = "";
    let cut = false;
    const show = (last: Item[], status: "ok" | "error") => {
      sink.emit("ground", [
        ...(text === "" ? [] : [code("clingo", text.slice(0, MAX_GROUND))]),
        ...(messages ? [printed(countLines(messages, input.firstLine))] : []),
        ...last,
      ]);
      sink.end(status);
    };
    sink.step("grounding");
    const stop = command(engine, input, [...argumentsOf(input), "--text"], {
      said: (all) => {
        for (const said of all) {
          if (!("stream" in said) || cut) continue;
          if (said.stream === "stderr") {
            messages += said.text;
            continue;
          }
          text += said.text;
          if (text.length <= MAX_GROUND) continue;
          // Nobody reads more, and it may never end.
          cut = true;
          stop();
          show(
            [
              note(
                `The ground program is longer than ${grouped(MAX_GROUND)} characters: this is its start.`,
              ),
            ],
            "ok",
          );
        }
      },
      alive: () => sink.step("grounding"),
      ended: (status) => show([], failure(status) ? "error" : "ok"),
      failed: (why) => show([printed(`clingo broke down: ${why}.\n`)], "error"),
      late: (limit) =>
        show(
          [note(`Stopped after ${seconds(limit)}: this is a part of the ground program.`)],
          "ok",
        ),
    });
    return stop;
  };
}
