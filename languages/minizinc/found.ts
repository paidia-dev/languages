/**
 * What a run of MiniZinc found, as the items of five outputs: the solutions, what the model draws of them,
 * the way of an optimization to its best one, the statistics and the flat model. It is told the messages of the
 * command (stream.ts). A sentence here says no more than the solver reported: that there is nothing
 * more to find, or nothing better, is known from the status that ends a search, which a search
 * that was stopped does not give.
 */
import type { Item } from "@paidia/protocol";
import { traceItem } from "@paidia/worker";
import type { Sink } from "../shared-run.ts";
import {
  type Cell,
  cell,
  code,
  count,
  grouped,
  MAX_CELL,
  MAX_ROWS,
  note,
  Rows,
  rowsOf,
  shortened,
  table,
} from "../show.ts";
import { jsonEntries, readJson, readValues, type Variable } from "./dzn.ts";
import { drawn, type Moment } from "./drawing.ts";
import type { Part } from "./solve.ts";
import {
  asksForAll,
  type Drawing,
  drawingOf,
  isCompiler,
  MAX_FLAT,
  MAX_NAMED,
  type Message,
  solverOf,
} from "./stream.ts";

/** How often a table that grows is drawn again. */
const REDRAW_MS = 500;
/** A solver that ends by itself so near its limit was ended by it. */
const NEAR = 0.95;

const WITHIN = " within the gap that the arguments allow";
/** Whether the arguments let a solver call a solution optimal that is only near enough to it. */
function allowsGap(argv: string[]): boolean {
  return argv.some(
    (arg, i) =>
      /^--(abs|rel)Gap$/.test(arg) ||
      // Cbc's own options, handed through.
      (/^--(cbc|solver|backend)-?(arg|flag)s?$/i.test(argv[i - 1] ?? "") &&
        /ratio|allow/i.test(arg)),
  );
}

type Solution = Extract<Message, { type: "solution" }>;

/** The statuses that end a search, for a model without a solution or without a best one. */
const NONE: Record<string, string> = {
  UNSATISFIABLE: "No solution: the constraints cannot all hold.",
  UNBOUNDED: "No solution is the best: the objective has no bound.",
  UNSAT_OR_UNBOUNDED: "No best solution: there is none at all, or the objective has no bound.",
};

const titleOf = ({ number, objective }: { number: number; objective: string | undefined }) =>
  `Solution ${number}${objective === undefined ? "" : ` (objective ${objective})`}`;

const NO_DRAWING = `The model draws nothing. MiniZinc's own functions for it are in "ide/vis.mzn":
vis_gantt for a schedule, vis_geost_2d for shapes in a plane, vis_bar for numbers, vis_graph for a graph.
For example: output vis_gantt(start, duration);`;

/** The outputs that are made here. */
type Shows = Exclude<Part, "run">;

export class Found {
  readonly #sink: Pick<Sink<Shows>, "emit">;
  readonly #keepObjective: boolean;
  /** Whether the reader asked for all solutions. */
  readonly #all: boolean;
  readonly #gap: boolean;
  readonly #chuffed: boolean;
  readonly #limit: number | undefined;
  /** What the model asks for, as the compiler says. */
  #method: string | undefined;
  readonly #solutions = new Rows<{
    number: number;
    time: number;
    objective: string | undefined;
    variables: Variable[];
    /** For each drawing. */
    drawings: unknown[];
  }>();
  readonly #drawings: Drawing[] = [];
  #last: Variable[] = [];
  #total = 0;
  #status = "";
  #time = 0;
  #flat = "";
  /** The variables that Gecode or Chuffed gave bounds, as they have none. */
  readonly #unbounded = new Set<string>();
  /** The names that a constraint or the objective of the flat model reaches, once it is whole. */
  #reached: Set<string> | undefined;
  /** By whose they are and their name. A solver counts on with each solution: the last one stays. */
  readonly #statistics = new Map<string, Cell[]>();
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** `argv`: the reader's arguments. `limit`: the milliseconds the whole run may take. */
  constructor(sink: Pick<Sink<Shows>, "emit">, argv: string[], limit: number | undefined) {
    this.#sink = sink;
    this.#keepObjective = argv.includes("--output-objective");
    this.#all = asksForAll(argv);
    this.#gap = allowsGap(argv);
    this.#chuffed = solverOf(argv).includes("chuffed");
    this.#limit = limit;
  }

  /** Whether the model has something to optimize: its solutions then get better and better. */
  get optimizing(): boolean {
    return this.#method !== undefined && this.#method !== "satisfy";
  }

  /**
   * Takes text of the command in, and gives back what is to be printed: a warning that only Gecode
   * gives, as text, is left out where the bounds change nothing.
   */
  hear(text: string): string {
    return text.replace(
      /^.*Unbounded variable (\S+) given maximum.*\n?/gm,
      (line, name: string) => {
        if (this.#idle(name)) return "";
        if (this.#unbounded.size <= MAX_NAMED) this.#unbounded.add(name);
        return line;
      },
    );
  }

  /**
   * Whether the bounds that a solver gave a variable change nothing: no constraint and no objective
   * reaches it, so that any value does. How many solutions there are depends on them all the same.
   */
  #idle(name: string): boolean {
    if (this.#all || this.#status === "ALL_SOLUTIONS") return false;
    if (this.#flat === "" || this.#flat.length > MAX_FLAT) return false;
    this.#reached ??= reachedIn(this.#flat);
    return !this.#reached.has(name);
  }

  /** Takes a message in, and gives it back as the reader asked for it. */
  add(message: Message): Message {
    switch (message.type) {
      case "flat":
        this.#flat += message.text;
        break;
      case "trace": {
        const drawing = drawingOf(message);
        if (drawing) this.#drawings.push(drawing);
        break;
      }
      case "more":
        this.#total += message.solutions;
        break;
      case "unbounded":
        // Gecode names them itself, and HiGHS and Cbc need no bounds.
        if (this.#chuffed) this.#unbounded.add(message.name);
        break;
      case "status":
        this.#status = message.status;
        break;
      case "end":
        this.#time = message.time;
        break;
      case "statistics": {
        const { statistics } = message;
        if (isCompiler(statistics)) this.#method = String(statistics["method"]);
        const of = isCompiler(statistics) ? "Compiler" : "Solver";
        for (const [name, value] of Object.entries(statistics))
          this.#statistics.set(`${of} ${name}`, [
            of,
            name,
            typeof value === "number" ? value : String(value),
          ]);
        break;
      }
      case "solution":
        return this.#solution(message);
    }
    return message;
  }

  #solution(message: Solution): Solution {
    this.#total++;
    const { dzn, json } = message.output;
    const variables = dzn === undefined ? readJson(json ?? "{}") : readValues(dzn);
    const objective = variables.find(({ name }) => name === "_objective")?.text;
    this.#last = variables.filter(({ name }) => name !== "_objective");
    const drawings = this.#drawings.map(({ section }) => message.output[section]);
    this.#solutions.add(
      { number: this.#total, time: message.time ?? 0, objective, variables: this.#last, drawings },
      (dzn ?? json ?? "").length + JSON.stringify(drawings).length,
    );
    this.#timer ??= setTimeout(() => {
      this.#timer = undefined;
      this.#draw();
    }, REDRAW_MS);
    if (this.#keepObjective) return message;
    // This package asked for the objective, not the reader.
    const own = jsonEntries(json ?? "{}").filter((entry) => !entry.startsWith('"_objective"'));
    return {
      ...message,
      output: {
        ...message.output,
        ...(dzn === undefined ? {} : { dzn: dzn.replace(/^_objective = .*;\n/m, "") }),
        ...(json === undefined ? {} : { json: `{${own.join(",")}}` }),
      },
    };
  }

  #draw(): void {
    if (this.#total === 0) return;
    this.#sink.emit("solution", [this.#table()]);
    if (!this.optimizing) return;
    this.#sink.emit("optimization", [this.#way()]);
    this.#sink.emit("drawing", this.#pictures());
  }

  /** The solutions for one of the drawings. */
  #moments(drawing: number): Moment[] {
    return this.#solutions
      .shown(this.optimizing)
      .map(({ time, drawings }) => ({ time, data: drawings[drawing] }));
  }

  /** What the model draws of its best or only solution, and what is one picture of all solutions. */
  #pictures(): Item[] {
    const best = this.optimizing ? this.#solutions.shown(true).at(-1) : undefined;
    const items = this.#drawings.flatMap((drawing, i): Item[] => {
      const { item, each } = drawn(drawing, this.#moments(i));
      return each && !this.#hasBest ? [] : [item];
    });
    // A better solution takes the place of the one before.
    return [...(best && items.length > 0 ? [note(titleOf(best))] : []), ...items].map(
      (item, i): Item => ({ ...item, id: `drawing-${i}`, op: "replace" }),
    );
  }

  /** What it draws of several solutions, a step for each. */
  #steps(): Item | undefined {
    const rows = this.#solutions.shown(this.optimizing);
    if (rows.length < 2) return undefined;
    const each = this.#drawings.flatMap((drawing, i) => {
      const items = drawn(drawing, this.#moments(i)).each?.();
      return items ? [items] : [];
    });
    if (each.length === 0) return undefined;
    const steps = rows.map((row, i) => ({
      title: titleOf(row),
      items: each.flatMap((items) => items[i] ?? []),
    }));
    // It opens at the best solution, or at the first of several.
    const start = this.optimizing ? steps.length - 1 : 0;
    return traceItem(steps, { more: rows.length < this.#total, start });
  }

  #drawn(why: string | undefined): Item[] {
    if (this.#total === 0) return [note(this.says(why))];
    if (this.#drawings.length === 0) return [note(NO_DRAWING)];
    const steps = this.#steps();
    const items = steps ? [steps] : [];
    if (!this.optimizing) return [...this.#pictures(), ...items];
    // The best solution is there already, and gives its place to the steps if they reach it.
    const kept = (steps?.data as { steps: unknown[] } | undefined)?.steps.length;
    if (kept !== this.#solutions.shown(true).length) return items;
    const gone = this.#drawings.flatMap((drawing, i) =>
      drawn(drawing, this.#moments(i)).each ? [i + 1] : [],
    );
    const clear = (i: number): Item => ({ ...note(""), id: `drawing-${i}`, op: "clear" });
    return [...[0, ...gone].map(clear), ...items];
  }

  /** Whether one solution is the one to look at. */
  get #hasBest(): boolean {
    return this.optimizing || this.#total === 1;
  }

  /** One row for each solution. */
  #table(): Item {
    const rows = this.#solutions.shown(this.optimizing);
    const names = [...new Set(rows.flatMap(({ variables }) => variables.map((v) => v.name)))];
    return table(
      ["Solution", ...names],
      rows.map(({ number, variables }) => [
        number,
        ...names.map((name) =>
          cell(shortened(variables.find((v) => v.name === name)?.text ?? "", MAX_CELL)),
        ),
      ]),
      "solutions",
    );
  }

  #way(): Item {
    return table(
      ["Seconds", "Solution", "Objective"],
      this.#solutions
        .shown(true)
        .map(({ number, time, objective }) => [time / 1000, number, cell(objective ?? "")]),
      "way",
    );
  }

  /** Whether a status ended the search: nothing more, or nothing better, is left to find. */
  get #ended(): boolean {
    return (
      this.#status === "ALL_SOLUTIONS" ||
      this.#status === "OPTIMAL_SOLUTION" ||
      this.#status in NONE
    );
  }

  /** Why the search ended early, if that is known. */
  #stop(why: string | undefined): string | undefined {
    if (why || this.#ended || !this.#limit || this.#time < NEAR * this.#limit) return why;
    return stoppedAfter(this.#limit);
  }

  /** What the first output says of a search that ended early: the command says nothing, or little. */
  early(): string | undefined {
    const more = this.#total > 0 && (this.optimizing || this.#all);
    return !this.#ended && (more || this.#stop(undefined)) ? this.says() : undefined;
  }

  /** What is known of the solutions. `why`: what ended the run early. */
  says(why?: string): string {
    return `${this.#says(why)}${this.#warning}`;
  }

  #says(why: string | undefined): string {
    const stop = this.#stop(why);
    const reason = stop ? `: ${stop}` : "";
    const none = NONE[this.#status];
    if (none) return none;
    if (this.#total === 0) {
      if (stop) return `No solution found: ${stop}.`;
      return this.#status === "UNKNOWN"
        ? "No solution found: the solver does not say whether there is one."
        : "No solution to show: nothing was solved.";
    }
    if (this.optimizing)
      return this.#status === "OPTIMAL_SOLUTION"
        ? `The last solution is optimal${this.#gap ? WITHIN : ""}.`
        : `The last solution is the best found, not proven optimal${reason}.`;
    const solutions = count(this.#total, "solution");
    if (this.#status === "ALL_SOLUTIONS") return `${solutions}: all there are.`;
    if (stop || this.#all) return `${solutions} found, and there may be more${reason}.`;
    return `${solutions}. There may be more: the argument -a asks for all.`;
  }

  /**
   * What a solver made of variables without bounds, beside what is said of the result: Gecode says
   * it in the first output only, and Chuffed not at all.
   */
  get #warning(): string {
    if (this.#unbounded.size === 0) return "";
    if (this.#total === 0 && !(this.#status in NONE)) return "";
    // Of more than this many, not all are known.
    const all = this.#unbounded.size > MAX_NAMED;
    const reached = [...this.#unbounded].filter((name) => !this.#idle(name));
    if (reached.length === 0 && !all) return "";
    // The compiler's names, as those of an array's elements, say nothing to the reader.
    const own = reached.filter((name) => !name.startsWith("X_INTRODUCED_"));
    const named = own.slice(0, MAX_NAMED);
    const more = all || reached.length > named.length ? " and others" : "";
    const which = named.length > 0 ? `${named.join(", ")}${more}` : "some variables";
    return this.#chuffed
      ? ` This may be incorrect: Chuffed looked only from -500,000,000 to 500,000,000 for ${which}, as the model gives no bounds.`
      : ` Gecode warns that this may be incorrect: the model gives no bounds for ${which}.`;
  }

  /** The last tables, and what is known of the whole. `why`: what ended the run early. */
  finish(why?: string): void {
    clearTimeout(this.#timer);
    this.#draw();
    const shown = this.#solutions.shown(this.optimizing).length;
    this.#sink.emit("solution", [
      note([this.says(why), ...rowsOf(shown, this.#total, this.optimizing)].join(" ")),
      ...(this.#hasBest ? this.#last.flatMap(arrayOf) : []),
    ]);
    this.#sink.emit("drawing", this.#drawn(why));
    this.#sink.emit("optimization", [note(this.#best(why))]);
    this.#sink.emit(
      "statistics",
      this.#statistics.size > 0
        ? [table(["Of", "Name", "Value"], [...this.#statistics.values()])]
        : [note(`No statistics: ${why ?? "nothing was solved"}.`)],
    );
    this.#sink.emit("flatzinc", this.#flatModel(why));
  }

  #best(why: string | undefined): string {
    if (this.#method === "satisfy")
      return "Nothing to optimize: the model asks for any solution (solve satisfy).";
    if (this.#total === 0 || this.#status in NONE) return this.says(why);
    const stop = this.#stop(why);
    const text =
      this.#status === "OPTIMAL_SOLUTION"
        ? `The last objective is ${this.#gap ? `the best${WITHIN}` : "proven to be the best"}.`
        : `The last objective is the best found, not proven to be the best${stop ? `: ${stop}` : ""}.`;
    return `${text}${this.#warning}`;
  }

  #flatModel(why: string | undefined): Item[] {
    if (this.#flat === "") {
      const none = this.#method
        ? "MiniZinc gives none with these arguments"
        : "nothing was compiled";
      return [note(`No flat model: ${why ?? none}.`)];
    }
    // The command line in it is this package's, not the reader's.
    const flat = this.#flat.slice(0, MAX_FLAT).replace(/^% Command line invocation:.*\n/m, "");
    if (this.#flat.length <= MAX_FLAT) return [code("minizinc", flat)];
    // Cut after a whole line, if there is one.
    const whole = flat.slice(0, flat.lastIndexOf("\n") + 1 || flat.length);
    return [
      code("minizinc", whole),
      note(`The flat model is longer than ${grouped(MAX_FLAT)} characters: this is its start.`),
    ];
  }
}

/** What the constraints and the objective of a flat model name, also by way of a declaration. */
function reachedIn(flat: string): Set<string> {
  const reached = new Set<string>();
  const declared = new Map<string, string[]>();
  const next: string[] = [];
  const namesIn = (text: string) => text.replace(/"[^"]*"/g, "").match(/[A-Za-z]\w*/g) ?? [];
  for (const line of flat.split("\n")) {
    if (/^(constraint|solve)\b/.test(line)) next.push(...namesIn(line));
    // array [1..2] of var int: xs:: output_array([1..2]) = [x,y];
    const [, name, value] = /^(?:var|array)\b.*?: *([A-Za-z]\w*)(?:.*?\s=(.*))?/.exec(line) ?? [];
    if (name && value) declared.set(name, namesIn(value));
  }
  for (let name = next.pop(); name !== undefined; name = next.pop()) {
    if (reached.has(name)) continue;
    reached.add(name);
    next.push(...(declared.get(name) ?? []));
  }
  return reached;
}

export const stoppedAfter = (ms: number) =>
  `stopped after ${ms / 1000} second${ms === 1000 ? "" : "s"}`;

/** An array of a solution as a table of its own. */
function arrayOf({ name, list, grid }: Variable): Item[] {
  const cells = (values: string[]) => values.map((value) => cell(shortened(value, MAX_CELL)));
  if (grid && grid.rows.length > 0) {
    const width = Math.max(...grid.rows.map(({ values }) => values.length));
    const named = grid.rows.some(({ index }) => index !== undefined);
    const columns = grid.columns ?? Array.from({ length: width }, (_, i) => String(i + 1));
    return [
      note(`${name}:`),
      table(
        [...(named ? [""] : []), ...columns],
        grid.rows
          .slice(0, MAX_ROWS)
          .map(({ index = "", values }) => [...(named ? [index] : []), ...cells(values)]),
      ),
      ...(grid.rows.length > MAX_ROWS
        ? [note(`${count(grid.rows.length - MAX_ROWS, "more row")} not shown.`)]
        : []),
    ];
  }
  if (!list || list.values.length === 0) return [];
  const { values, indices } = list;
  return [
    note(`${name}:`),
    table(
      ["Index", "Value"],
      cells(values.slice(0, MAX_ROWS)).map((value, i) => [indices?.[i] ?? i + 1, value]),
    ),
    ...(values.length > MAX_ROWS
      ? [note(`${count(values.length - MAX_ROWS, "more row")} not shown.`)]
      : []),
  ];
}
