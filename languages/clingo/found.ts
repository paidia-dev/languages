/**
 * What a run of clingo found, as the items of four outputs: the answer sets, as tables and as graphs, the way
 * of an optimization to its best one, and the statistics. It is told what playground.cpp reports. A
 * sentence here says no more than clingo reported: after a run that ended early, or after several
 * calls of `solve`, less is known.
 */
import type { Item } from "@paidia/protocol";
import { traceItem } from "@paidia/worker";
import type { Sink } from "../shared-run.ts";
import {
  type Cell,
  cell,
  count,
  kept,
  MAX_CELL,
  MAX_ROWS,
  note,
  Rows,
  rowsOf,
  shortened,
  table,
} from "../show.ts";
import { compareTerms, readAtom } from "./atoms.ts";
import { graph } from "./graph.ts";

/** A report about the answer sets. */
export type Report =
  | {
      type: "answer";
      ms: number;
      /** The call of `solve`, from 1. */
      step: number;
      number: number;
      /** The answer set is a step to these consequences. */
      of?: "brave" | "cautious";
      /** `--opt-mode=enum`: clingo lists answer sets and looks for no best one. */
      listed?: boolean;
      /** Known to be optimal when it was found, which only `--opt-mode=optN` gives. */
      optimal?: boolean;
      costs?: string[];
      priorities?: string[];
      /** Left out when there are too many answer sets. */
      atoms?: string[];
    }
  | {
      type: "bound";
      ms: number;
      step: number;
      level: number;
      bound: string;
      priorities?: string[];
    }
  /** The answer sets from here on are not printed. */
  | { type: "cut"; printed: number }
  /** All but `calls` is about the last call of `solve`. */
  | {
      type: "end";
      calls: number;
      result: "sat" | "unsat" | "unknown";
      /** Nothing is left to search. */
      complete?: boolean;
      optimum?: boolean;
      interrupted?: boolean;
      /** Not all answer sets were asked for. */
      limited?: boolean;
    };
type Answer = Extract<Report, { type: "answer" }>;
type Bound = Extract<Report, { type: "bound" }>;
type End = Extract<Report, { type: "end" }>;

/** How often a table that grows is drawn again. */
const REDRAW_MS = 500;
/** More predicates than this share a column. */
const MAX_COLUMNS = 8;

/** The outputs that a run fills beside the command's text. */
type Shows = "answers" | "graph" | "optimization" | "statistics";

const NO_GRAPH =
  "No graph: it is drawn from the atoms node(X) and edge(X,Y) that the program shows. attr(node,X,label,L) and attr(edge,(X,Y),label,L) give a label, attr(node,X,style,bold) makes a node stand out.";

/** Atoms in one cell, as many as fit. */
function cut(atoms: string[]): string {
  const all = atoms.join(" ");
  return all.length > MAX_CELL
    ? `${shortened(all, MAX_CELL)} (${count(atoms.length, "atom")})`
    : all;
}

export class Found {
  readonly #sink: Pick<Sink<Shows>, "emit">;
  readonly #maximises: boolean;
  /** Whether the program has something to optimize. */
  readonly #optimizes: boolean;
  readonly #answers = new Rows<Answer>();
  readonly #way = new Rows<Answer | Bound>();
  #wayTotal = 0;
  /** The last one that came whole. */
  #last: Answer | undefined;
  #total = 0;
  /** Those known to be optimal. */
  #optimal = 0;
  #calls = 1;
  #cut = false;
  #end: End | undefined;
  #statistics = "";
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** `program`: its text, with the reader's input. */
  constructor(sink: Pick<Sink<Shows>, "emit">, program: string) {
    this.#sink = sink;
    this.#maximises = /#maximi[sz]e/.test(program);
    this.#optimizes = /#(min|max)imi[sz]e|:~/.test(program);
  }

  /** Whether clingo came to its own end. */
  get ended(): boolean {
    return this.#end !== undefined;
  }

  add(report: Report): void {
    if (report.type === "cut") {
      this.#cut = true;
      return;
    }
    if (report.type === "end") {
      this.#end = report;
      this.#calls = Math.max(this.#calls, report.calls);
      return;
    }
    this.#calls = Math.max(this.#calls, report.step);
    if (report.type === "bound") this.#wayRow(report);
    else {
      this.#total++;
      if (report.optimal) this.#optimal++;
      if (report.atoms) {
        this.#last = report;
        let size = 0;
        for (const atom of report.atoms) size += atom.length;
        this.#answers.add(report, size);
      }
      if (report.costs) this.#wayRow(report);
    }
    this.#timer ??= setTimeout(() => {
      this.#timer = undefined;
      this.#draw();
    }, REDRAW_MS);
  }

  /** Text of clingo's statistics. */
  addStatistics(text: string): void {
    this.#statistics = kept(this.#statistics, text);
  }

  #wayRow(row: Answer | Bound): void {
    this.#wayTotal++;
    this.#way.add(row, 0, row.type === "answer");
  }

  /** Whether the last answer set is more than the last of a list: the best one, or the consequences. */
  get #leads(): boolean {
    const last = this.#last;
    return this.#calls === 1 && !!last && (!!last.of || (!!last.costs && !last.listed));
  }

  #draw(): void {
    if (this.#last) this.#sink.emit("answers", [this.#table(this.#answers.shown(this.#leads))]);
    // The best so far, until the end has them all.
    if (this.#leads) this.#sink.emit("graph", this.#graphs(this.#last ? [this.#last] : []));
    if (this.#wayTotal > 0) this.#sink.emit("optimization", [this.#wayTable()]);
  }

  /** The graph of each answer set that has one, a step for each; it opens at the best. */
  #graphs(answers: readonly Answer[]): Item[] {
    const steps = answers.flatMap(({ atoms = [], costs, number, step }) => {
      const item = graph(atoms);
      const call = this.#calls > 1 ? `Call ${step}, answer` : "Answer";
      const title = `${call} ${number}${costs ? ` (cost ${shortened(costs.join(" "), 40)})` : ""}`;
      return item ? [{ title, items: [item] }] : [];
    });
    const [one] = steps.at(-1)?.items ?? [];
    if (!one) return [];
    const start = this.#leads ? steps.length - 1 : 0;
    const trace = traceItem(steps, { more: answers.length < this.#total, start });
    const kept = (trace.data as { steps: unknown[] }).steps.length;
    // Of a search with more steps than a page takes there is the best alone.
    const isAlone = steps.length === 1 || (this.#leads && kept < steps.length);
    return [{ ...(isAlone ? one : trace), id: "graph", op: "replace" }];
  }

  /** One row for each answer set: its cost, and the atoms of each predicate in a column. */
  #table(rows: Answer[]): Item {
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
    const several = this.#calls > 1;
    const costs = rows.some((answer) => answer.costs);
    return table(
      [
        ...(several ? ["Call"] : []),
        "Answer",
        ...(costs ? ["Cost"] : []),
        ...(own ? own.map((signature) => signature || "Terms") : ["Atoms"]),
      ],
      rows.map((answer, i) => [
        ...(several ? [answer.step] : []),
        answer.number,
        ...(costs
          ? [
              answer.costs?.length === 1
                ? cell(answer.costs[0] ?? "")
                : (answer.costs ?? []).join(" "),
            ]
          : []),
        ...(own
          ? own.map((signature) => cut(parts[i]?.get(signature) ?? []))
          : [cut(answer.atoms ?? [])]),
      ]),
      "answers",
    );
  }

  /** The costs, a column for each priority, the highest first, and the bounds. */
  #wayTable(): Item {
    const rows = this.#way.shown(true);
    const prioritiesOf = (row: Answer | Bound) =>
      row.priorities ?? (row.type === "answer" ? (row.costs ?? []).map((_, i) => `${i + 1}`) : []);
    const levels = [...new Set(rows.flatMap(prioritiesOf))].sort((a, b) => Number(b) - Number(a));
    const several = this.#calls > 1;
    return table(
      [
        ...(several ? ["Call"] : []),
        "Seconds",
        "Answer",
        ...(levels.length > 1 ? levels.map((level) => `Cost at priority ${level}`) : ["Cost"]),
        "Bound",
      ],
      rows.map((row): Cell[] => {
        const own = prioritiesOf(row);
        const costs = (levels.length > 1 ? levels : [levels[0] ?? "1"]).map((level) => {
          const cost = row.type === "answer" ? row.costs?.[own.indexOf(level)] : undefined;
          return cost === undefined ? null : cell(cost);
        });
        const at =
          row.type === "bound" && levels.length > 1 ? ` at priority ${own[row.level] ?? "?"}` : "";
        return [
          ...(several ? [row.step] : []),
          Math.round(row.ms) / 1000,
          row.type === "answer" ? row.number : null,
          ...costs,
          row.type === "bound" ? `at least ${row.bound}${at}` : null,
        ];
      }),
      "way",
    );
  }

  /** What is said in the first output when the limit ended the worker before clingo could. */
  late(why: string): string {
    const last = this.#last;
    // clingo prints the last answer set only at its end.
    const text =
      this.#cut && last?.atoms && this.#leads
        ? `Answer: ${last.number}\n${last.atoms.join(" ")}\n`
        : "";
    return `${text}${this.#says(why)}\n`;
  }

  /**
   * The last tables, and what is known of the whole. `why`: what ended the run early; `failed`:
   * whether that was an error.
   */
  finish(why?: string, failed = false): void {
    clearTimeout(this.#timer);
    this.#draw();
    const rows = this.#answers.shown(this.#leads).length;
    const last = this.#last;
    this.#sink.emit("answers", [
      note([this.#says(why), ...(last ? rowsOf(rows, this.#total, this.#leads) : [])].join(" ")),
      ...(last && (this.#total === 1 || this.#leads) ? relations(last) : []),
    ]);
    // Of consequences only the last have a meaning.
    const graphs = this.#graphs(last?.of ? [last] : this.#answers.shown(this.#leads));
    const none = note(last ? NO_GRAPH : this.#says(why));
    this.#sink.emit("graph", graphs.length > 0 ? graphs : [none]);
    this.#sink.emit("optimization", [note(this.#best(why))]);
    // clingo prints statistics after an error too: all are 0 if it solved nothing.
    const statistics = failed && this.#total === 0 ? "" : this.#statistics.trim();
    this.#sink.emit("statistics", [
      statistics !== ""
        ? { kind: "text/plain", data: `${statistics}\n` }
        : note(`No statistics: ${this.#noStatistics(why)}.`),
    ]);
  }

  /** Why the search ended early, if it did. */
  #stop(why: string | undefined): string | undefined {
    return why ?? (this.#end?.interrupted ? "the search was stopped" : undefined);
  }

  #says(why: string | undefined): string {
    const end = this.#end;
    const stop = this.#stop(why);
    const reason = stop ? `: ${stop}` : "";
    const calls = `in ${count(this.#calls, "solve call")}`;
    const last = this.#last;
    if (this.#total === 0) {
      // Of what was searched: a bound or an assumption may leave out answer sets of the program.
      if (end?.result === "unsat")
        return this.#calls === 1
          ? "No answer set: the search is complete."
          : `No answer set ${calls}.`;
      if (stop || !end) return `No answer set found: ${stop ?? "nothing was solved"}.`;
      return "No answer set found: clingo does not say whether there is one.";
    }
    const sets = count(this.#total, last?.of ? "step" : "answer set");
    // What clingo reports of its search is about the last call only.
    if (this.#calls > 1) return `${sets} ${calls}${reason}.`;
    if (last?.of)
      return end?.complete
        ? `The last row has the ${last.of} consequences.`
        : `The last row has the ${last.of} consequences as far as they are known${reason}.`;
    if (this.#leads) {
      if (!end?.optimum)
        return `The last answer set is the best found, not proven optimal${reason}.`;
      const optimal = this.#optimal;
      const which = optimal > 1 ? `${count(optimal, "answer set")} are` : "answer set is";
      const more = optimal > 0 && !end.complete ? `, and there may be more${reason}` : "";
      return `The last ${which} optimal${more}.`;
    }
    if (end?.complete) return `${sets}: the search is complete.`;
    if (stop) return `${sets} found, and there may be more${reason}.`;
    return `${sets}. There may be more${end?.limited ? ": the argument 0 asks for all" : ""}.`;
  }

  #best(why: string | undefined): string {
    if (this.#total === 0) return this.#says(why);
    if (!this.#last?.costs)
      return this.#optimizes
        ? "Nothing was optimized: clingo reported no cost."
        : "Nothing was optimized: that needs a #minimize, #maximize or weak constraint.";
    const stop = this.#stop(why);
    const reason = stop ? `: ${stop}` : "";
    const left = this.#wayTotal - this.#way.shown(true).length;
    return [
      this.#calls > 1
        ? `The costs found in ${count(this.#calls, "solve call")}${reason}.`
        : this.#last.listed
          ? "clingo listed answer sets with their costs; it did not look for the best one."
          : this.#end?.optimum
            ? "The last cost is proven to be the best."
            : `The last cost is the best found, not proven to be the best${reason}.`,
      ...(this.#maximises && this.#last.costs.some((cost) => cost.startsWith("-"))
        ? ["What #maximize adds counts as negative."]
        : []),
      ...(left > 0 ? [`${count(left, "more row")} not shown.`] : []),
    ].join(" ");
  }

  #noStatistics(why: string | undefined): string {
    if (why) return why;
    const end = this.#end;
    return end && (end.result !== "unknown" || end.interrupted)
      ? "clingo gives none with these arguments"
      : "clingo solved nothing";
  }
}

/** One answer set as relations: a table for each predicate, a column for each argument. */
function relations({ number, atoms = [] }: Answer): Item[] {
  const predicates = new Map<string, string[][]>();
  const plain: string[] = [];
  for (const atom of atoms) {
    const { signature, args } = readAtom(atom);
    const rows = predicates.get(signature);
    if (args.length === 0 || signature === "") plain.push(atom);
    else if (rows) rows.push(args);
    else predicates.set(signature, [args]);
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
