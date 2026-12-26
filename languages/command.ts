/**
 * Runs a command-line program built by Emscripten in a worker of its own, which a run worker starts
 * for one run and ends with it (docs/plan.md L55). A search may go on for minutes without a pause:
 * here it does not hold the messages of the run worker, runs of two playgrounds do not share
 * anything, `end` stops it at once wherever it is, and its memory goes back to the browser.
 *
 * The worker's script is command-worker.ts, bundled with the program's own glue.
 */
import { type Nested, nested } from "./nested.ts";

/** What the program is given. */
export interface Job {
  module: WebAssembly.Module;
  argv: string[];
  /** The program's files, by their whole path. */
  files: Record<string, string | Uint8Array>;
  /** Where it runs: `/` without it. */
  cwd?: string;
  /** Its environment: Emscripten's own without it. Its module must export `ENV`. */
  env?: Record<string, string>;
  stdin: string;
}

/** What the program says, in its order. */
export type Said =
  | { stream: "stdout" | "stderr"; text: string }
  /** What the package's own entry point reports beside the text. */
  | { event: unknown };

/** Why a program broke down that ended itself, for what it cannot go on with. */
export const GAVE_UP = "it gave up";

/** What comes from the worker. */
export type FromWorker = { said: Said[] } | { status: number } | { failed: string };

export interface Follow {
  said(said: Said[]): void;
  /** The program ended with this exit status. */
  ended(status: number): void;
  /** The program broke down: it trapped, or the browser has no memory for it. */
  failed(why: string): void;
}

/** What starts a worker of each script. */
const starters = new Map<string, () => Nested>();

/** Starts `script` on `job`. The function it gives back ends it at once: nothing is heard after. */
export function launch(script: string, job: Job, follow: Follow): () => void {
  let start = starters.get(script);
  if (!start) {
    start = nested(new Blob([script], { type: "text/javascript" }));
    starters.set(script, start);
  }
  const worker = start();
  let over = false;
  const finish = () => {
    over = true;
    worker.end();
  };
  const hear = (message: FromWorker) => {
    if (over) return;
    if ("said" in message) return follow.said(message.said);
    finish();
    if ("status" in message) follow.ended(message.status);
    else follow.failed(message.failed);
  };
  worker.listen(hear, (why) => hear({ failed: why || "the browser could not start it" }));
  worker.send(job);
  return finish;
}

/** How often the host hears that a run goes on: it counts its limit from the last word. */
const ALIVE_MS = 2000;
/** The longest wait a timer takes. */
const LONGEST_MS = 2 ** 31 - 1;

export interface FollowWithin extends Follow {
  /** Now and then while the program runs. */
  alive(): void;
  /** The time is over; the program was ended. */
  late(): void;
}

/**
 * Starts `script` on `job` and ends it when `ms` are over, wherever it is; 0 is no limit. A program
 * with a limit of its own gets time beyond it here, to end by itself. `end` ends it at once;
 * `within` sets the limit again, from now.
 */
export function launchWithin(
  script: string,
  job: Job,
  ms: number,
  follow: FollowWithin,
): { end(): void; within(ms: number): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const alive = setInterval(follow.alive, ALIVE_MS);
  const over = () => {
    clearTimeout(timer);
    clearInterval(alive);
  };
  const end = launch(script, job, {
    said: follow.said,
    ended: (status) => {
      over();
      follow.ended(status);
    },
    failed: (why) => {
      over();
      follow.failed(why);
    },
  });
  const stop = () => {
    over();
    end();
  };
  const within = (limit: number) => {
    clearTimeout(timer);
    if (limit > 0)
      timer = setTimeout(
        () => {
          stop();
          follow.late();
        },
        Math.min(limit, LONGEST_MS),
      );
  };
  within(ms);
  return { end: stop, within };
}
