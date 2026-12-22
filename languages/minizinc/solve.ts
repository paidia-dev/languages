/**
 * One run of MiniZinc, which five outputs show: what the command prints, the solution as tables,
 * the way of an optimisation to its best solution, the statistics, and the flat model the solver
 * was given. The command runs in a worker of its own (../command.ts), with `--json-stream`: its
 * messages are the data of the tables, and the text of the command is made from them (stream.ts).
 *
 * A run ends after `LIMIT_MS`, or the reader's `--time-limit`. The solvers then stop by themselves
 * with the best solution found; if one does not come to that (the compiler has no limit of its own
 * in a browser), the worker is ended and this file says what was found.
 */
import type { Item } from "@paidia/protocol";
import { GAVE_UP, launchWithin, type Said } from "../command.ts";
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
import { readValues, type Variable } from "./dzn.ts";
import {
  countLines,
  DATA,
  FLAT,
  isCompiler,
  MAX_FLAT,
  type Message,
  MODEL,
  rangeOf,
  Text,
  WHOLE,
} from "./stream.ts";

export const PARTS = ["run", "solution", "optimisation", "statistics", "flatzinc"] as const;
export type Part = (typeof PARTS)[number];

/** How long a run may take, unless the reader's arguments say otherwise. */
export const LIMIT_MS = 60_000;
/** How long MiniZinc has to end by itself after its limit. */
const GRACE_MS = 5000;
/** How often a table that grows is drawn again. */
const REDRAW_MS = 500;
/** Characters of a cell, and those the first output prints. */
const MAX_CELL = 2000;
const MAX_PRINTED = 24 << 20;

/** What this package adds when a solver cannot take a model: the solver calls that a bug. */
const NOT_THE_MODEL =
  "This is a limit of the solver, not an error in the model. Another solver may take it: --solver gecode, chuffed, highs or cbc.\n";

/** What a run needs: the module, the worker's script and MiniZinc's library, by path. */
export interface Engine {
  module: WebAssembly.Module;
  script: string;
  library: Record<string, string>;
}

export interface Input {
  text: string;
  firstLine: number;
  /** The data of the model, in MiniZinc's own notation or as JSON. */
  stdin: string;
  argv: string[];
}

const seconds = (ms: number) => `${ms / 1000} second${ms === 1000 ? "" : "s"}`;

/** The number after one of `names` in the reader's arguments. */
function numberOf(argv: string[], names: string[]): number | undefined {
  const at = argv.findLastIndex((arg) => names.includes(arg));
  const value = Number(argv[at + 1]);
  return at < 0 || !Number.isFinite(value) ? undefined : value;
}

/** The milliseconds a run may take, and the options that say so. */
export function limitOf(argv: string[]): { ms: number; options: string[] } {
  const whole = numberOf(argv, ["--time-limit"]);
  if (whole !== undefined) return { ms: whole, options: [] };
  // A limit for the solver alone: the compiler has the time of a run beside it.
  const solver = numberOf(argv, ["-t", "--solver-time-limit", "--fzn-time-limit"]);
  if (solver !== undefined) return { ms: solver === 0 ? 0 : solver + LIMIT_MS, options: [] };
  return { ms: LIMIT_MS, options: ["--time-limit", String(LIMIT_MS)] };
}

const dataFile = (stdin: string) => `${DATA}.${stdin.trimStart().startsWith("{") ? "json" : "dzn"}`;

/** The command's arguments: what this package needs to know, the files, the reader's options. */
export function argumentsOf({ stdin, argv }: Input): string[] {
  return [
    "--json-stream",
    ...["--output-mode", "dzn", "--output-objective", "--output-time"],
    ...["--statistics", "--intermediate", "--fzn", FLAT],
    ...limitOf(argv).options,
    MODEL,
    ...(stdin.trim() === "" ? [] : [dataFile(stdin)]),
    ...argv,
  ];
}

type Problem = Extract<Message, { type: "error" | "warning" }>;

/** The errors and warnings about the document, as marks for the editor. */
function marks(problems: Problem[], source: string): Item[] {
  const data = problems.flatMap((message) => {
    const range = rangeOf(message, source);
    return range
      ? [
          {
            range,
            severity: message.type === "error" ? 1 : 2,
            source: "minizinc",
            message: message.message,
          },
        ]
      : [];
  });
  return data.length > 0 ? [{ kind: "application/vnd.playground.diagnostics+json", data }] : [];
}

export function solve(engine: Engine, input: Input): Start<Part> {
  return (sink) => {
    const { argv, firstLine } = input;
    const { ms } = limitOf(argv);
    const text = new Text(argv);
    const { print, flush } = printer((items) => sink.emit("run", items));
    let pending: ReturnType<typeof setTimeout> | undefined;
    let room = MAX_PRINTED;
    /** Whether the last line that was printed has not ended. */
    let open = false;
    const say = (stream: "stdout" | "stderr", words: string) => {
      if (words === "" || room <= 0) return;
      open = !words.endsWith("\n");
      print(stream, words.slice(0, room));
      room -= words.length;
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

    const found = new Found(sink, argv.includes("--output-objective"));
    const problems: Problem[] = [];
    /** Whether an error was printed: one inside a solution's output is only a message. */
    let complained = false;
    /** Whether solutions are counted, no longer printed. */
    let counting = false;
    /** The best solution so far, which the command prints when it is the last. */
    let held: Message | undefined;
    const release = () => {
      if (held) say("stdout", text.of(held).text);
      held = undefined;
    };

    function hear(said: Said): void {
      if ("stream" in said) {
        if (said.stream === "stderr") complained = true;
        say(said.stream, countLines(said.text, firstLine));
        return;
      }
      const message = said.event as Message;
      if (message.type === "error" || message.type === "warning") problems.push(message);
      if (message.type === "more" && !counting) {
        counting = true;
        const others = "the others are counted, and only one each second and the last are printed";
        if (!found.optimising || text.intermediate)
          say("stderr", `The first ${count(WHOLE, "solution")} are printed; ${others}.\n`);
      }
      const shown = found.add(message);
      if (message.type === "solution" && found.optimising && !text.intermediate) held = shown;
      else {
        if (message.type === "status") release();
        const { stream, text: words } = text.of(shown);
        say(stream, stream === "stderr" ? countLines(words, firstLine) : words);
      }
    }

    /** `why`: what ended the run early. */
    function finish(why: string | undefined): void {
      release();
      if (!complained)
        for (const problem of problems)
          if (problem.type === "error") say("stderr", `Error: ${problem.message}\n`);
      if (
        problems.some(
          (problem) =>
            problem.type === "error" &&
            /cannot handle constraint|not supported by/.test(problem.message),
        )
      )
        say("stderr", NOT_THE_MODEL);
      settle();
      sink.emit("run", marks(problems, input.text));
      found.finish(why);
    }

    sink.step("solving");
    const run = launchWithin(
      engine.script,
      {
        module: engine.module,
        argv: argumentsOf(input),
        files: {
          ...engine.library,
          [`/${MODEL}`]: input.text,
          [`/${dataFile(input.stdin)}`]: input.stdin,
        },
        stdin: "",
      },
      ms === 0 ? 0 : ms + GRACE_MS,
      {
        said: (all) => {
          for (const said of all) hear(said);
        },
        alive: () => sink.step("solving"),
        ended: (status) => {
          finish(
            status === 0 ? undefined : "MiniZinc found an error, which the first output shows",
          );
          sink.end(status === 0 ? "ok" : "error");
        },
        failed: (why) => {
          say("stderr", `${open ? "\n" : ""}MiniZinc broke down: ${why}.\n`);
          if (why === GAVE_UP) say("stderr", NOT_THE_MODEL);
          complained = true;
          finish(`MiniZinc broke down: ${why}`);
          sink.end("error");
        },
        late: () => {
          const why = `stopped after ${seconds(ms)}`;
          release();
          settle();
          sink.emit("run", [printed(`${found.late(seconds(ms))}\n`)]);
          finish(why);
          sink.end("ok");
        },
      },
    );
    // The reader's Stop: the outputs that ask next show what there is.
    return () => {
      run.end();
      finish("the run was stopped");
    };
  };
}

type Solution = Extract<Message, { type: "solution" }>;

/** What a run without a solution means, by its status. */
const NONE: Record<string, string> = {
  UNSATISFIABLE: "No solution: the constraints cannot all hold.",
  UNBOUNDED: "No best solution: the objective has no bound.",
  UNSAT_OR_UNBOUNDED: "No best solution: there is none at all, or the objective has no bound.",
  UNKNOWN: "No solution found in the time given: there may be one, or none.",
};

/** What a run found, as it comes. */
class Found {
  readonly #sink: Sink<Part>;
  readonly #keepObjective: boolean;
  /** Whether the model has something to optimise: its solutions then get better and better. */
  optimising = false;
  #solutions: { time: number; objective: string | undefined; variables: Variable[] }[] = [];
  #total = 0;
  #status = "";
  #flat = "";
  /** By whose they are and their name. A solver counts on with each solution: the last one stays. */
  readonly #statistics = new Map<string, Cell[]>();
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(sink: Sink<Part>, keepObjective: boolean) {
    this.#sink = sink;
    this.#keepObjective = keepObjective;
  }

  /** Takes a message in, and gives it back as the reader asked for it. */
  add(message: Message): Message {
    switch (message.type) {
      case "flat":
        this.#flat += message.text;
        break;
      case "more":
        this.#total += message.solutions;
        break;
      case "status":
        this.#status = message.status;
        break;
      case "statistics": {
        const { statistics } = message;
        if (isCompiler(statistics)) this.optimising = statistics["method"] !== "satisfy";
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
    const { dzn } = message.output;
    const variables = readValues(dzn ?? "");
    const objective = variables.find(({ name }) => name === "_objective")?.text;
    const solution = {
      time: message.time ?? 0,
      objective,
      variables: variables.filter(({ name }) => name !== "_objective"),
    };
    // The last row is the best one: it stays when there are too many.
    if (this.#solutions.length >= MAX_ROWS) this.#solutions.pop();
    this.#solutions.push(solution);
    this.#timer ??= setTimeout(() => {
      this.#timer = undefined;
      this.#draw();
    }, REDRAW_MS);
    if (dzn === undefined || this.#keepObjective) return message;
    // This package asked for the objective, not the reader.
    return {
      ...message,
      output: { ...message.output, dzn: dzn.replace(/^_objective = .*;\n/m, "") },
    };
  }

  #draw(): void {
    if (this.#total > 0) this.#sink.emit("solution", [this.#table()]);
    if (this.#total > 0 && this.optimising) this.#sink.emit("optimisation", [this.#way()]);
  }

  /** One row for each solution. */
  #table(): Item {
    const names = [...new Set(this.#solutions.flatMap((s) => s.variables.map((v) => v.name)))];
    return table(
      ["Solution", ...names],
      this.#solutions.map(({ variables }, i) => [
        this.#number(i),
        ...names.map((name) =>
          cell(shortened(variables.find((v) => v.name === name)?.text ?? "", MAX_CELL)),
        ),
      ]),
      "solutions",
    );
  }

  /** The number of row `i`: the last one is the last solution. */
  #number = (i: number) => (i === MAX_ROWS - 1 ? this.#total : i + 1);

  #way(): Item {
    return table(
      ["Seconds", "Solution", "Objective"],
      this.#solutions.map(({ time, objective }, i) => [
        time / 1000,
        this.#number(i),
        cell(objective ?? ""),
      ]),
      "way",
    );
  }

  /** What is said when the limit ended the worker before MiniZinc could. */
  late(limit: string): string {
    if (this.#total === 0)
      return `Stopped after ${limit}, with no solution found: the model may have one, or none.`;
    return this.optimising
      ? `Stopped after ${limit}. The solution above is the best found so far; it is not proven to be the best.`
      : `Stopped after ${limit}, with ${count(this.#total, "solution")} found; there may be more.`;
  }

  /** The last tables, and what is known of the whole. `why`: what ended the run early. */
  finish(why: string | undefined): void {
    clearTimeout(this.#timer);
    this.#draw();
    // The command line in it is this package's, not the reader's.
    const flat = this.#flat.replace(/^% Command line invocation:.*\n/m, "");
    this.#sink.emit("solution", this.#conclusion(why));
    this.#sink.emit("optimisation", [note(this.#best(why))]);
    this.#sink.emit(
      "statistics",
      this.#statistics.size > 0
        ? [table(["Of", "Name", "Value"], [...this.#statistics.values()])]
        : [note(`No statistics: ${why ?? "nothing was solved"}.`)],
    );
    this.#sink.emit(
      "flatzinc",
      flat === ""
        ? [note(`No flat model: ${why ?? "nothing was compiled"}.`)]
        : [
            code("minizinc", flat.slice(0, MAX_FLAT)),
            ...(flat.length > MAX_FLAT
              ? [note(`The first ${grouped(MAX_FLAT)} characters. The flat model is longer.`)]
              : []),
          ],
    );
  }

  #conclusion(why: string | undefined): Item[] {
    if (this.#total === 0)
      return [
        note(
          why
            ? `No solution to show: ${why}.`
            : (NONE[this.#status] ?? "No solution to show: nothing was solved."),
        ),
      ];
    const last = this.#solutions.at(-1);
    const all = this.#status === "ALL_SOLUTIONS";
    let text: string;
    if (this.optimising)
      text =
        this.#status === "OPTIMAL_SOLUTION"
          ? "The last solution is optimal."
          : `The last solution is the best found, not proven optimal: ${why ?? "the search was stopped"}.`;
    else if (all) text = `${count(this.#total, "solution")}: all there are.`;
    else if (why) text = `${count(this.#total, "solution")} found, and there may be more: ${why}.`;
    else
      text = `${count(this.#total, "solution")}. There may be more: the argument -a asks for all.`;
    if (this.#total > MAX_ROWS)
      text += ` The table has the first ${grouped(MAX_ROWS - 1)} and the last.`;
    const arrays =
      this.optimising || this.#total === 1 ? (last?.variables ?? []).flatMap(shown) : [];
    return [note(text), ...arrays];
  }

  #best(why: string | undefined): string {
    if (this.#total === 0 && why) return `Nothing to show: ${why}.`;
    if (this.#total === 0 && this.optimising)
      return NONE[this.#status] ?? "Nothing to show: nothing was solved.";
    if (!this.optimising)
      return "Nothing to optimise: the model asks for any solution (solve satisfy).";
    return this.#status === "OPTIMAL_SOLUTION"
      ? "The last objective is proven to be the best."
      : `The last objective is the best found, not proven to be the best: ${why ?? "the search was stopped"}.`;
  }
}

/** An array of a solution as a table of its own. */
function shown({ name, list, grid }: Variable): Item[] {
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
