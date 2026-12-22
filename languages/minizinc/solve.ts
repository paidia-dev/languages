/**
 * One run of MiniZinc, which five outputs show: what the command prints, the solution as tables,
 * the way of an optimisation to its best solution, the statistics, and the flat model the solver
 * was given (found.ts). The command runs in a worker of its own (../command.ts), with `--json-stream`: its
 * messages are the data of the tables, and the text of the command is made from them (stream.ts).
 *
 * A run ends after `LIMIT_MS`, or the reader's `--time-limit`. The solvers then stop by themselves
 * with the best solution found; if one does not come to that (the compiler has no limit of its own
 * in a browser), the worker is ended and the outputs say what was found.
 */
import type { Item } from "@paidia/protocol";
import { GAVE_UP, launchWithin, type Said } from "../command.ts";
import { printer } from "../print.ts";
import type { Start } from "../shared-run.ts";
import { count, grouped, printed } from "../show.ts";
import { Found, stoppedAfter } from "./found.ts";
import { countLines, DATA, FLAT, type Message, MODEL, rangeOf, Text, WHOLE } from "./stream.ts";

export const PARTS = ["run", "solution", "optimisation", "statistics", "flatzinc"] as const;
export type Part = (typeof PARTS)[number];

/** How long a run may take, unless the reader's arguments say otherwise. */
export const LIMIT_MS = 60_000;
/** How long MiniZinc has to end by itself after its limit. */
const GRACE_MS = 5000;
/** Characters the first output prints. */
const MAX_PRINTED = 24 << 20;
/** As many errors and warnings become marks. */
const MAX_PROBLEMS = 1000;

const SOLVERS = ["gecode", "chuffed", "highs", "cbc"];

/** What this package adds when a solver cannot take a model: the solver calls that a bug. */
export function notTheModel(argv: string[]): string {
  const at = argv.lastIndexOf("--solver");
  const own = at < 0 ? "gecode" : (argv[at + 1] ?? "").toLowerCase();
  const [first, ...others] = SOLVERS.filter((solver) => !own.includes(solver));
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
  const solver = numberOf(argv, ["-t", "--solver-time-limit", "--fzn-time-limit"]);
  if (solver !== undefined)
    return { ms: solver === 0 ? 0 : solver + LIMIT_MS, options: [], whole: false };
  return { ms: LIMIT_MS, options: ["--time-limit", String(LIMIT_MS)], whole: true };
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
        found.hear(said.text);
        say(said.stream, countLines(said.text, firstLine));
        return;
      }
      const message = said.event as Message;
      if (message.type === "error" || message.type === "warning")
        if (problems.length < MAX_PROBLEMS) problems.push(message);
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
        say("stderr", notTheModel(argv));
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
          release();
          const early = status === 0 ? found.early() : undefined;
          if (early) {
            settle();
            sink.emit("run", [printed(`${early}\n`)]);
          }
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
          settle();
          sink.emit("run", [printed(`${found.says(why)}\n`)]);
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
