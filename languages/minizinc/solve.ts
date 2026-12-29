/**
 * One run of MiniZinc, which six outputs show: what the command prints, the solution as tables, what
 * the model draws of it (drawing.ts), the way of an optimization to its best solution, the statistics,
 * and the flat model the solver was given (found.ts). The command runs in a worker of its own
 * (../command.ts), with `--json-stream`: its messages are the data of the tables, and the text of the
 * command is made from them (stream.ts).
 *
 * A run ends after `LIMIT_MS`, or the reader's `--time-limit`. The solvers then stop by themselves
 * with the best solution found; if one does not come to that (the compiler has no limit of its own
 * in a browser), the worker is ended and the outputs say what was found.
 */
import type { Item } from "@paidia/protocol";
import { GAVE_UP, launchWithin, type Said } from "../command.ts";
import type { Start } from "../shared-run.ts";
import { ending } from "../ended.ts";
import { count, Room } from "../show.ts";
import { Found, stoppedAfter } from "./found.ts";
import {
  ALL_SOLUTIONS,
  countLines,
  DATA,
  DRAWINGS,
  FLAT,
  type Message,
  MODEL,
  NUMBER,
  rangeOf,
  solverOf,
  Text,
  WHOLE,
} from "./stream.ts";

export const PARTS = [
  "run",
  "solution",
  "drawing",
  "optimization",
  "statistics",
  "flatzinc",
] as const;
export type Part = (typeof PARTS)[number];

/** How long a run may take, unless the reader's arguments say otherwise. */
export const LIMIT_MS = 60_000;
/** How long MiniZinc has to end by itself after its limit. */
const GRACE_MS = 5000;
/** As many errors and warnings become marks. */
const MAX_PROBLEMS = 1000;

const SOLVERS = ["gecode", "chuffed", "highs", "cbc"];

/**
 * What this package adds when a solver cannot take a model: the solver calls that a bug. `words`:
 * what it says. Chuffed takes no floats.
 */
export function notTheModel(argv: string[], words = ""): string {
  const own = solverOf(argv);
  const [first, ...others] = SOLVERS.filter(
    (solver) => !own.includes(solver) && !(solver === "chuffed" && /float/i.test(words)),
  );
  const last = others.pop();
  return `This is a limit of the solver, not an error in the model. Another solver may take it: --solver ${[first, ...others].join(", ")} or ${last}.\n`;
}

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

/** The options that limit the solver alone. */
const SOLVER_LIMITS = ["-t", "--solver-time-limit", "--fzn-time-limit"];

/** The number after one of `names` in the reader's arguments. */
function numberOf(argv: string[], names: string[]): number | undefined {
  const at = argv.findLastIndex((arg) => names.includes(arg));
  const value = Number(argv[at + 1]);
  return at < 0 || !Number.isFinite(value) ? undefined : value;
}

/**
 * The milliseconds a run may take, 0 for no limit, and the options that say so. `whole`: whether
 * MiniZinc keeps to that limit by itself.
 */
export function limitOf(argv: string[]): { ms: number; options: string[]; whole: boolean } {
  const whole = numberOf(argv, ["--time-limit"]);
  if (whole !== undefined) return { ms: whole, options: [], whole: true };
  // A limit for the solver alone: the compiler has the time of a run beside it.
  const solver = numberOf(argv, SOLVER_LIMITS);
  if (solver !== undefined)
    return { ms: solver === 0 ? 0 : solver + LIMIT_MS, options: [], whole: false };
  return { ms: LIMIT_MS, options: ["--time-limit", String(LIMIT_MS)], whole: true };
}

/** The options that say how many solutions to print. */
const HOW_MANY = [...ALL_SOLUTIONS, ...NUMBER];

/** The parameters of the outputs (`params` in the manifest) as MiniZinc's own options; the reader's arguments win. */
export function withSettings(argv: readonly string[], args: unknown): string[] {
  const { seconds, all } = (args ?? {}) as { seconds?: number; all?: boolean };
  const given = [...argv];
  const limited = numberOf(given, ["--time-limit", ...SOLVER_LIMITS]) !== undefined;
  return [
    ...(seconds === undefined || limited ? [] : ["--time-limit", String(seconds * 1000)]),
    ...(all && !given.some((arg) => HOW_MANY.includes(arg)) ? ["-a"] : []),
    ...given,
  ];
}

const dataFile = (stdin: string) => `${DATA}.${stdin.trimStart().startsWith("{") ? "json" : "dzn"}`;

/** The command's arguments: what this package needs to know, the files, the reader's options. */
export function argumentsOf({ stdin, argv }: Input): string[] {
  const compiles = argv.includes("-c") || argv.includes("--compile");
  const mode = argv.lastIndexOf("--output-mode");
  return [
    "--json-stream",
    ...["--output-mode", "dzn", "--output-objective"],
    // Compiling alone, MiniZinc does not know this one.
    ...(compiles ? [] : ["--output-time"]),
    ...["--statistics", "--intermediate", "--fzn", FLAT],
    // Their data come all the same, but not as text for the first output. With `--output-output-item` MiniZinc
    // refuses a model that has no other output.
    ...(argv.includes("--output-output-item") ? [] : ["--not-sections", DRAWINGS.join()]),
    ...limitOf(argv).options,
    MODEL,
    ...(stdin.trim() === "" ? [] : [dataFile(stdin)]),
    ...argv,
    // The tables are made from the values. The text of the items is there in each mode.
    ...(mode >= 0 && argv[mode + 1] === "item" ? ["--output-mode", "dzn"] : []),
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
    const { ms, whole } = limitOf(argv);
    const text = new Text(argv, firstLine);
    const room = new Room();
    /** Whether the last line that was printed has not ended. */
    let open = false;
    const say = (stream: "stdout" | "stderr", words: string) => {
      if (words === "") return;
      const { text: fits, full } = room.take(words);
      if (fits !== "") {
        open = !fits.endsWith("\n");
        sink.print("run", stream, fits);
      }
      if (full) sink.print("run", "stderr", full);
    };

    const found = new Found(sink, argv, whole ? ms : undefined);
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
        say(said.stream, countLines(found.hear(said.text), firstLine));
        return;
      }
      const message = said.event as Message;
      if (message.type === "error" || message.type === "warning")
        if (problems.length < MAX_PROBLEMS) problems.push(message);
      if (message.type === "more" && !counting) {
        counting = true;
        const others = "the others are counted, and only one each second and the last are printed";
        if (!found.optimizing || text.intermediate)
          say("stderr", `The first ${count(WHOLE, "solution")} are printed; ${others}.\n`);
      }
      const shown = found.add(message);
      if (message.type === "solution" && found.optimizing && !text.intermediate) held = shown;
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
      const refused = problems.find(
        ({ type, message }) =>
          type === "error" && /cannot handle constraint|not supported by/.test(message),
      );
      if (refused) say("stderr", notTheModel(argv, refused.message));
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
          release();
          const early = status === 0 ? found.early() : undefined;
          if (early) sink.emit("run", [ending(`${early}\n`)]);
          finish(
            status === 0 ? undefined : "MiniZinc found an error, which the first output shows",
          );
          sink.end(status === 0 ? "ok" : "error");
        },
        failed: (why) => {
          say("stderr", `${open ? "\n" : ""}MiniZinc broke down: ${why}.\n`);
          if (why === GAVE_UP) say("stderr", notTheModel(argv));
          complained = true;
          finish(`MiniZinc broke down: ${why}`);
          sink.end("error");
        },
        late: () => {
          const why = stoppedAfter(ms);
          release();
          sink.emit("run", [ending(`${found.says(why)}\n`)]);
          finish(why);
          sink.end("ok");
        },
      },
    );
    // Who still reads a run that another takes the place of is shown what there is.
    return () => {
      run.end();
      finish("the run was stopped");
    };
  };
}
