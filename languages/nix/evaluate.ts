/**
 * An evaluation by Nix (evaluator/main.cc), which three outputs show: the value, the value as JSON,
 * and the derivations in it. A fourth shows the expression as Nix parses it. The evaluator runs in a
 * worker of its own (../command.ts).
 */
import type { Item } from "@paidia/protocol";
import { type Job, launchWithin, type Said } from "../command.ts";
import { printer } from "../print.ts";
import type { Sink, Start } from "../shared-run.ts";
import { code, ending, grouped, kept, note, printed, Room } from "../show.ts";
import { countLines, DIRECTORY, marks, PROGRAM, type Report } from "./messages.ts";

export const PARTS = ["run", "json", "derivations"] as const;
export type Part = (typeof PARTS)[number];

/** How long an evaluation may take. */
export const LIMIT_SECONDS = 60;
/** Longer JSON is cut, and a longer expression. */
const MAX_CODE = 1 << 19;

/** What an evaluation needs: the module, the worker's script, and the libraries' files by path. */
export interface Engine {
  module: WebAssembly.Module;
  script: string;
  library: Library;
}

export interface Library {
  /** Nix's search path: `nixpkgs=/libraries/nixpkgs:…`. */
  path: string;
  files: Record<string, string>;
}

export interface Input {
  text: string;
  firstLine: number;
  /** The files beside the code. */
  files: { name: string; text: string }[];
  stdin: string;
  argv: string[];
}

function start(
  { module, script, library }: Engine,
  input: Input,
  argv: string[],
  sink: Sink<never>,
  follow: { said(said: Said): void; ended(status: number): void; broke(why: string): void },
): () => void {
  const job: Job = {
    module,
    // The colours of a terminal, where `<nixpkgs>` is, and what `~` is, which Nix must know.
    env: { CLICOLOR_FORCE: "1", NIX_PATH: library.path, HOME: DIRECTORY },
    argv: [PROGRAM, ...argv, ...input.argv],
    cwd: DIRECTORY,
    files: {
      ...library.files,
      ...Object.fromEntries(input.files.map(({ name, text }) => [`${DIRECTORY}/${name}`, text])),
      [PROGRAM]: input.text,
    },
    stdin: input.stdin,
  };
  sink.step("evaluating");
  return launchWithin(script, job, LIMIT_SECONDS * 1000, {
    said: (all) => {
      for (const said of all) follow.said(said);
    },
    alive: () => sink.step("evaluating"),
    ended: follow.ended,
    failed: (why) => follow.broke(`Nix broke down: ${why}.`),
    late: () => follow.broke(`Stopped after ${LIMIT_SECONDS} seconds.`),
  }).end;
}

/** `text` as code, cut after a whole line where it is long. */
function shown(language: string, text: string): Item[] {
  if (text.length <= MAX_CODE) return [code(language, text)];
  const end = text.lastIndexOf("\n", MAX_CODE) + 1 || MAX_CODE;
  return [
    code(language, text.slice(0, end)),
    note(`This is the start: ${grouped(end)} of ${grouped(text.length)} characters.`),
  ];
}

export function evaluate(engine: Engine, input: Input): Start<Part> {
  return (sink) => {
    const { print, flush } = printer((items) => sink.emit("run", items));
    const room = new Room();
    const reports: Report[] = [];
    let messages = "";
    let pending: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      clearTimeout(pending);
      pending = undefined;
      flush();
    };
    const say = (stream: "stdout" | "stderr", text: string) => {
      const { text: fits, full } = room.take(text);
      if (fits !== "") print(stream, fits);
      if (full) print("stderr", full);
      // What the printer keeps for the next line goes out if none comes.
      pending ??= setTimeout(settle, 50);
    };
    /** Gives the two other outputs what was reported for them, and `why` there is no more. */
    const finish = (why: Item[]) => {
      for (const [part, type] of [
        ["json", "json"],
        ["derivations", "derivations"],
      ] as const) {
        const own = reports.flatMap((report) => (report.type === type ? [report] : []));
        sink.emit(part, [
          ...own.flatMap(({ text, error }) =>
            text === undefined ? [printed(`${error}\n`)] : shown("json", text),
          ),
          ...why,
          ...(own.length + why.length === 0 ? [note("Nothing was evaluated.")] : []),
        ]);
      }
    };
    const stop = start(engine, input, [], sink, {
      said: (said) => {
        if ("event" in said) {
          reports.push(said.event as Report);
          return;
        }
        const text = said.stream === "stderr" ? countLines(said.text, input.firstLine) : said.text;
        if (said.stream === "stderr") messages = kept(messages, text);
        say(said.stream, text);
      },
      ended: (status) => {
        settle();
        sink.emit("run", marks(reports, input.text));
        finish(status === 0 ? [] : [printed(messages)]);
        sink.end(status === 0 ? "ok" : "error");
      },
      broke: (why) => {
        settle();
        sink.emit("run", [ending(`${why}\n`)]);
        finish([ending(`${why}\n`)]);
        sink.end("error");
      },
    });
    // Who still reads a run that another takes the place of is shown what there is.
    return () => {
      stop();
      settle();
    };
  };
}

/** The expression as `nix-instantiate --parse` prints it. */
export function parse(engine: Engine, input: Input): Start<"parsed"> {
  return (sink) => {
    let text = "";
    let messages = "";
    const show = (last: Item[], status: "ok" | "error") => {
      sink.emit("parsed", [
        ...(text === "" ? [] : shown("nix", text)),
        ...(messages === "" ? [] : [printed(messages)]),
        ...last,
      ]);
      sink.end(status);
    };
    // To parse reads no library.
    const alone = { ...engine, library: { path: "", files: {} } };
    return start(alone, { ...input, argv: [] }, ["--parse"], sink, {
      said: (said) => {
        if ("event" in said) return;
        if (said.stream === "stdout") text += said.text;
        else messages = kept(messages, countLines(said.text, input.firstLine));
      },
      ended: (status) => show([], status === 0 ? "ok" : "error"),
      broke: (why) => show([ending(`${why}\n`)], "error"),
    });
  };
}
