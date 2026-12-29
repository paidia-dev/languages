/**
 * The messages of `minizinc --json-stream`, and the text the command prints without it: a run of
 * this package reads the first, for its tables and marks, and shows the second.
 */
import type { Range } from "@paidia/protocol";
import { jsonEntries } from "./dzn.ts";

/** The names the reader's document and input have in MiniZinc's messages. */
export const MODEL = "model.mzn";
export const DATA = "data";
/** Where the model is flattened to: a device that solver.ts reads. */
export const FLAT = "/dev/flat";
/** Characters of the flat model that are shown; one more is sent, to know that there is more. */
export const MAX_FLAT = 1 << 19;
/** As many variables without bounds are named; one more is sent, to know that there are more. */
export const MAX_NAMED = 5;
/** The sections with the drawings of `ide/vis.mzn`: as many of one model are shown. */
export const DRAWINGS = Array.from({ length: 16 }, (_, i) => `mzn_vis_${i}`);
/** As many solutions come whole; then they are counted, and one each second still comes. */
export const WHOLE = 1000;

export interface Location {
  filename: string | null;
  firstLine: number;
  firstColumn: number;
  lastLine: number;
  lastColumn: number;
}

interface Frame {
  location: Location;
  description: string;
  /** Whether it is a variable of a comprehension, with its value. */
  isCompIter: boolean;
}

interface Problem {
  location?: Location;
  message: string;
  /** What was being evaluated, from the outside in. */
  stack?: Frame[];
}

/** An expression that `trace_exp` prints, with its place. */
interface Traced {
  message: string;
  location: Location;
}

export type Message =
  | {
      type: "solution";
      /** `json` as MiniZinc writes it: a number in it may be longer than JavaScript's (solver.ts). */
      output: { raw?: string; dzn?: string; json?: string; [section: string]: unknown };
      /** Milliseconds since the start. */
      time?: number;
    }
  | { type: "statistics"; statistics: Record<string, unknown> }
  | { type: "status"; status: Status; time?: number }
  | ({ type: "error"; what: string } & Problem)
  | ({ type: "warning" } & Problem)
  /** `message`: a text, a `Traced` in the section `trace_exp`, or the data of `trace_to_json_section`. */
  | { type: "trace"; section: string; message: unknown }
  | { type: "comment"; comment: string }
  | { type: "core"; core: string[] }
  /** Solutions that are counted only: of this package (solver.ts). */
  | { type: "more"; solutions: number }
  /** The time since the start, after a command that solves nothing. */
  | { type: "time"; time: number }
  /** A piece of the flat model: of this package (solver.ts). */
  | { type: "flat"; text: string }
  /** An integer variable of the flat model that has no bounds: of this package (solver.ts). */
  | { type: "unbounded"; name: string }
  /** The command ended after so many milliseconds: of this package (solver.ts). */
  | { type: "end"; time: number };

/** What `ide/vis.mzn` sends of a drawing when the model is compiled. */
export interface Drawing {
  /** The section of each solution that has its data. */
  section: string;
  /** The page that draws it in MiniZinc's IDE. */
  url: string;
  userData: unknown;
}

export function drawingOf(message: Message): Drawing | undefined {
  if (message.type !== "trace" || !DRAWINGS.includes(message.section)) return undefined;
  const { url, userData } = Object(message.message);
  return typeof url === "string" ? { section: message.section, url, userData } : undefined;
}

export type Status =
  | "ALL_SOLUTIONS"
  | "OPTIMAL_SOLUTION"
  | "UNSATISFIABLE"
  | "UNBOUNDED"
  | "UNSAT_OR_UNBOUNDED"
  | "UNKNOWN"
  | "ERROR";

const STATUS_TEXT: Record<Status, string> = {
  ALL_SOLUTIONS: "==========",
  OPTIMAL_SOLUTION: "==========",
  UNSATISFIABLE: "=====UNSATISFIABLE=====",
  UNBOUNDED: "=====UNBOUNDED=====",
  UNSAT_OR_UNBOUNDED: "=====UNSATorUNBOUNDED=====",
  UNKNOWN: "=====UNKNOWN=====",
  ERROR: "=====ERROR=====",
};

/** Finds the integer variables without bounds in a flat model, which comes in pieces. */
export class Unbounded {
  #line = "";

  read(text: string): string[] {
    const lines = (this.#line + text).split("\n");
    // The name is at the start of the line, which may be long.
    this.#line = (lines.pop() ?? "").slice(0, 1000);
    return lines.flatMap((line) => /^var int: ([^\s:;=]+)/.exec(line)?.[1] ?? []);
  }
}

/** The solver that the reader's arguments name, in lower case. */
export function solverOf(argv: string[]): string {
  const at = argv.lastIndexOf("--solver");
  return at < 0 ? "gecode" : (argv[at + 1] ?? "").toLowerCase();
}

/** The options that ask for all solutions. */
export const ALL_SOLUTIONS = ["-a", "--all", "--all-solns", "--all-solutions"];
/** The options that ask for a number of them. */
export const NUMBER = ["-n", "--num-solutions"];
/** Whether the reader's arguments ask for all solutions; as a number of them, 0 does. */
export const asksForAll = (argv: string[]): boolean =>
  argv.some(
    (arg, i) => ALL_SOLUTIONS.includes(arg) || (NUMBER.includes(arg) && argv[i + 1] === "0"),
  );
/** The options that only shape the text, with what they stand for. */
const SEPARATOR = ["--soln-sep", "--soln-separator", "--solution-separator"];
const COMMA = ["--soln-comma", "--solution-comma"];
const STATUS_OPTIONS: Record<string, Status[]> = {
  "--unsat-msg": ["UNSATISFIABLE"],
  "--unsatisfiable-msg": ["UNSATISFIABLE"],
  "--unbounded-msg": ["UNBOUNDED"],
  "--unsatorunbnd-msg": ["UNSAT_OR_UNBOUNDED"],
  "--unknown-msg": ["UNKNOWN"],
  "--error-msg": ["ERROR"],
  "--search-complete-msg": ["ALL_SOLUTIONS", "OPTIMAL_SOLUTION"],
};

const seconds = (ms: number) => `% time elapsed: ${(ms / 1000).toFixed(2)} s\n`;

/** `model.mzn:3.12-45`, or `model.mzn:3.12-4.5` over several lines, as MiniZinc writes it. */
export function placeText({ filename, firstLine, firstColumn, lastLine, lastColumn }: Location) {
  const end = firstLine === lastLine ? `${lastColumn}` : `${lastLine}.${lastColumn}`;
  return `${filename ?? ""}:${firstLine}.${firstColumn}-${end}`;
}

/** Where a problem arose, from the outside in: each place once, above what stands there. */
function stackText(stack: Frame[]): string {
  let line = "";
  return stack
    .map(({ location, isCompIter, description }) => {
      const before = line;
      line = `${location.filename}:${location.firstLine}`;
      const place = line === before ? "" : `${placeText(location)}\n`;
      return `${place}${isCompIter ? "    with" : "  in"} ${description}\n`;
    })
    .join("");
}

/** What the command prints, message by message, for the reader's arguments. */
export class Text {
  /** Whether the reader wants the better and better solutions, not only the best. */
  readonly intermediate: boolean;
  readonly #json: boolean;
  readonly #firstLine: number;
  /** Whether the text is the values of the variables, whatever the model's output items say. */
  readonly #values: boolean;
  readonly #time: boolean;
  readonly #compiler: boolean;
  readonly #solver: boolean;
  readonly #separator: string;
  readonly #comma: string;
  readonly #status = { ...STATUS_TEXT };
  #solutions = 0;

  /** `firstLine`: how many lines of the document are hidden from the reader. */
  constructor(argv: string[], firstLine = 0) {
    const has = (...names: string[]) => argv.some((arg) => names.includes(arg));
    const value = (names: string[]) => {
      const at = argv.findLastIndex((arg) => names.includes(arg));
      return at < 0 ? undefined : argv[at + 1];
    };
    this.intermediate =
      has(...ALL_SOLUTIONS) || has("-i", "--intermediate", "--intermediate-solutions");
    this.#json = has("--json-stream");
    this.#firstLine = firstLine;
    this.#values = value(["--output-mode"]) === "dzn";
    this.#time = has("--output-time");
    this.#compiler = has("-s", "--statistics", "--compiler-statistics");
    this.#solver = has("-s", "--statistics", "--solver-statistics");
    this.#separator = value(SEPARATOR) ?? "----------";
    this.#comma = value(COMMA) ?? "";
    for (const [name, statuses] of Object.entries(STATUS_OPTIONS)) {
      const text = value([name]);
      if (text !== undefined) for (const status of statuses) this.#status[status] = text;
    }
  }

  /** The text of a message; errors go to standard error by themselves (playground.cpp). */
  of(message: Message): { stream: "stdout" | "stderr"; text: string } {
    const out = (text: string) => ({ stream: "stdout" as const, text });
    if (["flat", "unbounded", "more", "end"].includes(message.type)) return out("");
    // This package asked for the time, not the reader.
    if (message.type === "time" && !this.#time) return out("");
    if (message.type === "statistics")
      if (!(isCompiler(message.statistics) ? this.#compiler : this.#solver)) return out("");
    if (this.#json) return out(`${this.#line(message)}\n`);
    switch (message.type) {
      case "solution": {
        const comma = this.#comma !== "" && this.#solutions++ > 0 ? `${this.#comma}\n` : "";
        const time = this.#time && message.time !== undefined ? seconds(message.time) : "";
        const separator = this.#separator === "" ? "" : `${this.#separator}\n`;
        return out(`${comma}${solutionText(message.output, this.#values)}${time}${separator}`);
      }
      case "status": {
        const text = this.#status[message.status];
        const time = this.#time && message.time !== undefined ? seconds(message.time) : "";
        return out(`${text === "" ? "" : `${text}\n`}${time}`);
      }
      case "statistics": {
        const title = "% Generated FlatZinc statistics:";
        return out(
          [
            ...(isCompiler(message.statistics) ? [title] : []),
            ...Object.entries(message.statistics).map(
              ([name, value]) => `%%%mzn-stat: ${name}=${JSON.stringify(value)}`,
            ),
            "%%%mzn-stat-end\n",
          ].join("\n"),
        );
      }
      case "warning": {
        const { location, stack = [] } = message;
        const place = location ? `${placeText(location)}\n` : "";
        return {
          stream: "stderr",
          text: `Warning: ${message.message}\n${stack.length > 0 ? stackText(stack) : place}\n`,
        };
      }
      case "trace": {
        const { section, message: traced } = message;
        if (drawingOf(message)) return out("");
        if (typeof traced === "string") return out(traced);
        // MiniZinc keeps this section for itself.
        if (section !== "trace_exp") return out(`${JSON.stringify(traced)}\n`);
        const { message: expression, location } = traced as Traced;
        return { stream: "stderr", text: `${placeText(location)}:\n  ${expression}\n` };
      }
      case "comment":
        return out(message.comment);
      case "time":
        return out(seconds(message.time));
      case "core":
        return out(`%%%mzn-core: [${message.core.join(", ")}]\n`);
      case "error":
        return out("");
      default:
        // A message this package does not know is shown as it came.
        return out(`${JSON.stringify(message)}\n`);
    }
  }

  /** The message as a line of the JSON stream, with its line numbers as the reader counts them. */
  #line(message: Message): string {
    const own = (key: string, value: unknown) =>
      typeof value === "number" && (key === "firstLine" || key === "lastLine")
        ? value - this.#firstLine
        : value;
    if (message.type !== "solution" || message.output.json === undefined)
      return JSON.stringify(message, own);
    const { json, ...output } = message.output;
    const rest = JSON.stringify({ ...message, output });
    // The section stands in the text as MiniZinc wrote it.
    return rest.replace(
      '"output":{',
      () => `"output":{"json":${json}${Object.keys(output).length > 0 ? "," : ""}`,
    );
  }
}

/** Whether statistics are those of the compiler, not of a solver. */
export const isCompiler = (statistics: Record<string, unknown>) => "flatTime" in statistics;

/**
 * The text of a solution: of the model's own output items, or else the values of its variables.
 * `values`: these in any case.
 */
function solutionText(
  { raw, dzn, json }: { raw?: string; dzn?: string; json?: string },
  values: boolean,
): string {
  if (json !== undefined)
    return `{\n${jsonEntries(json)
      .map((entry) => `  ${entry}`)
      .join(",\n")}\n}\n`;
  const text = (values ? dzn : undefined) ?? raw ?? dzn ?? "";
  return text === "" || text.endsWith("\n") ? text : `${text}\n`;
}

/** The innermost place of a message in the document; none when it is about another file. */
export function rangeOf({ location, stack = [] }: Problem, source: string): Range | undefined {
  const places = [...stack.map((frame) => frame.location), ...(location ? [location] : [])];
  const place = places.findLast(
    ({ filename, firstLine }) => filename?.endsWith(MODEL) && firstLine > 0,
  );
  if (!place) return undefined;
  const lines = source.split("\n");
  // Columns count code points, from 1, and the last one is inside.
  const at = (line: number, points: number) => {
    const index = Math.min(line - 1, lines.length - 1);
    const head = [...(lines[index] ?? "")].slice(0, Math.max(0, points));
    return { line: index, character: head.join("").length };
  };
  return {
    start: at(place.firstLine, place.firstColumn - 1),
    end: at(place.lastLine, place.lastColumn),
  };
}

/**
 * MiniZinc's text with its line numbers as the reader counts them, from the first line of their
 * code: the first `firstLine` lines of the document are hidden from them, and a place there says so.
 * A place that begins there and ends in the reader's code has the word `line` before its end.
 */
export function countLines(text: string, firstLine: number): string {
  return text.replace(
    /\/?\bmodel\.mzn:(\d+)(?:\.(\d+)-(?:(\d+)\.)?(\d+))?/g,
    (_, line: string, first?: string, lastLine?: string, last?: string) => {
      const hidden = (n: string) => Number(n) <= firstLine;
      const own = (n: string) => (hidden(n) ? n : String(Number(n) - firstLine));
      const place = `${MODEL}:${hidden(line) ? "hidden line " : ""}${own(line)}`;
      if (first === undefined) return place;
      const end = lastLine
        ? `${hidden(line) && !hidden(lastLine) ? "line " : ""}${own(lastLine)}.`
        : "";
      return `${place}.${first}-${end}${last}`;
    },
  );
}
