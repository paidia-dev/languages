/**
 * One run of clingo, which five outputs show: what the command prints, its answer sets as tables and as graphs,
 * the way of an optimization to its best answer set, and the statistics of the search (found.ts).
 * The command runs in a worker of its own (../command.ts); beside its text it reports each answer
 * set as data (playground.cpp).
 *
 * A run ends after `LIMIT_SECONDS`, or the reader's `--time-limit`. clingo then stops as on its own
 * command line, with its summary; if it does not come to that (it is still grounding, or in one
 * long step), the worker is ended and the outputs say what was found.
 */
import type { Item } from "@paidia/protocol";
import { type FollowWithin, type Job, launchWithin, type Said } from "../command.ts";
import { endedWith, ending } from "../ended.ts";
import type { Start } from "../shared-run.ts";
import { code, count, grouped, kept, MAX_KEPT, note, printed, Room } from "../show.ts";
import { Found, type Report } from "./found.ts";
import { countLines, PROGRAM, readMessages } from "./messages.ts";

export const PARTS = ["run", "answers", "graph", "optimization", "statistics"] as const;
export type Part = (typeof PARTS)[number];

/** How long a run may take, unless the reader's arguments say otherwise. */
export const LIMIT_SECONDS = 60;
/** How long clingo has to end by itself after its limit. */
const GRACE_MS = 3000;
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

/** What playground.cpp reports beside the answer sets. */
type Told = Report | { type: "limit"; seconds: number } | { type: "channel"; name?: "statistics" };

const seconds = (n: number) => `${n} second${n === 1 ? "" : "s"}`;

/**
 * The parameters of the outputs (`params` in the manifest) as clingo's own options; the reader's arguments win. One
 * answer set is what clingo does by itself, but for an optimization, where it goes on to the best. A number among the
 * arguments counts as the reader's own number of answer sets, also where it is another option's value (`--seed 5`):
 * clingo refuses a run that says it twice.
 */
export function withSettings(argv: readonly string[], args: unknown): string[] {
  const { models = 1, seconds } = (args ?? {}) as { models?: number; seconds?: number };
  const says = (option: RegExp) => argv.some((arg) => option.test(arg));
  return [
    ...(seconds === undefined || says(/^--time/) ? [] : [`--time-limit=${seconds}`]),
    ...(models === 1 || says(/^(?:\d+$|-n|--models)/) ? [] : [`--models=${models}`]),
    ...argv,
  ];
}

/** The command's arguments: the document, the reader's input as a second file, their options. */
export function argumentsOf({ stdin, argv }: Input): string[] {
  return [
    PROGRAM,
    ...(stdin.trim() !== "" && !argv.includes("-") ? ["-"] : []),
    ...(argv.some((arg) => arg.startsWith("--time")) ? [] : [`--time-limit=${LIMIT_SECONDS}`]),
    ...argv,
  ];
}

/** The statuses clingo has for an error: of its arguments, of memory, of the program, of its own. */
const known = (status: number) =>
  status === 1 || status === 33 || (status & 64) !== 0 || status >= 128;
/**
 * Whether a run failed. A run that `ended` as clingo does tells its result by the status, and 1
 * says that the search was interrupted. Without that end, only 0 is a success.
 */
export const failure = (status: number, ended: boolean) =>
  status !== 0 && (!ended || (status !== 1 && known(status)));

/** What a run says that needed more memory than there is: clasp's status 33, or the worker's word. */
const TOO_LARGE =
  "the program needs more memory than there is here (1 GB): its ground program is too large, or has no end";
const isFull = (status: number, messages: string) =>
  status === 33 || /^\*\*\* ERROR: \(\w+\): std::bad_alloc$/m.test(messages);
/** Why a run broke down, as the end of a sentence. */
const broken = (why: string) => (why === "out of memory" ? TOO_LARGE : `clingo broke down: ${why}`);
const sentence = (words: string) => `${words.charAt(0).toUpperCase()}${words.slice(1)}.\n`;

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
        const report = "event" in said ? (said.event as Told) : undefined;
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
    const room = new Room();
    const say = (stream: "stdout" | "stderr", text: string) => {
      const { text: fits, full } = room.take(text);
      sink.print("run", stream, fits);
      if (full) sink.print("run", "stderr", full);
    };
    const found = new Found(sink, `${input.text}\n${input.stdin}`);
    let messages = "";
    let channel = "";

    function hear(said: Said): void {
      if ("stream" in said) {
        if (channel === "statistics") found.addStatistics(said.text);
        else if (said.stream === "stderr") {
          messages = kept(messages, said.text);
          say("stderr", countLines(said.text, input.firstLine));
        } else say("stdout", said.text);
        return;
      }
      const report = said.event as Told;
      if (report.type === "channel") channel = report.name ?? "";
      else if (report.type !== "limit") found.add(report);
      if (report.type === "cut")
        say(
          "stderr",
          `The first ${count(report.printed, "answer set")} are printed; the others are counted, and the last one is printed at the end.\n`,
        );
    }

    sink.step("solving");
    const stop = command(engine, input, argumentsOf(input), {
      said: (all) => {
        for (const said of all) hear(said);
      },
      alive: () => sink.step("solving"),
      ended: (status) => {
        const failed = failure(status, found.ended);
        const full = failed && isFull(status, messages);
        sink.emit("run", marks(messages, input.text));
        if (full) sink.emit("run", [ending(sentence(TOO_LARGE))]);
        else if (failed && !known(status))
          sink.emit("run", [ending(`${endedWith(status, "clingo")}\n`)]);
        found.finish(
          full
            ? TOO_LARGE
            : failed
              ? "clingo found an error, which the first output shows"
              : undefined,
          failed,
        );
        sink.end(failed ? "error" : "ok");
      },
      failed: (why) => {
        sink.emit("run", [ending(sentence(broken(why)))]);
        found.finish(broken(why), true);
        sink.end("error");
      },
      late: (limit) => {
        const why = `stopped after ${seconds(limit)}`;
        sink.emit("run", [ending(found.late(why))]);
        found.finish(why);
        sink.end("ok");
      },
    });
    // Who still reads a run that another takes the place of is shown what there is.
    return () => {
      stop();
      found.finish("the run was stopped");
    };
  };
}

/** The ground program, as `clingo --text` prints it. */
export function ground(engine: Engine, input: Input): Start<"ground"> {
  return (sink) => {
    let text = "";
    let messages = "";
    let cut = false;
    const show = (last: Item[], status: "ok" | "error") => {
      // Cut after a whole line, if there is one.
      const whole = text.lastIndexOf("\n", MAX_GROUND) + 1 || MAX_GROUND;
      sink.emit("ground", [
        ...(text === "" ? [] : [code("clingo", cut ? text.slice(0, whole) : text)]),
        ...(messages ? [printed(countLines(messages, input.firstLine))] : []),
        ...(messages.length < MAX_KEPT
          ? []
          : [note(`Only the first ${grouped(MAX_KEPT)} characters of the messages are shown.`)]),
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
            messages = kept(messages, said.text);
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
      ended: (status) => {
        const failed = failure(status, false);
        const full = failed && isFull(status, messages);
        show(full ? [ending(sentence(TOO_LARGE))] : [], failed ? "error" : "ok");
      },
      failed: (why) => show([ending(sentence(broken(why)))], "error"),
      late: (limit) =>
        show(
          [
            note(
              text === ""
                ? `No ground program: stopped after ${seconds(limit)}.`
                : `This is a part of the ground program: stopped after ${seconds(limit)}.`,
            ),
          ],
          "ok",
        ),
    });
    return stop;
  };
}
