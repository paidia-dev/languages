/**
 * Runs a command-line program built by Emscripten in a worker of its own, which a run worker starts
 * for one run and ends with it (docs/plan.md L55). A search may go on for minutes without a pause:
 * here it does not hold the messages of the run worker, runs of two playgrounds do not share
 * anything, `end` stops it at once wherever it is, and its memory goes back to the browser.
 *
 * The worker's script is command-worker.ts, bundled with the program's own glue.
 */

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

/** The part of Node's worker threads that stands for a browser's `Worker` (see `launch`). */
interface NodeWorker {
  on(event: "message" | "error" | "exit", listener: (value: unknown) => void): void;
  postMessage(value: unknown): void;
  terminate(): Promise<number>;
}

const world = globalThis as unknown as {
  Worker?: typeof Worker;
  playground?: { node?: { getBuiltinModule(name: string): unknown } };
};

/** Makes a thread of Node's look like a browser's worker to the script. */
const IN_NODE = `{
  const { parentPort } = require("node:worker_threads");
  globalThis.self = globalThis;
  globalThis.WorkerGlobalScope ??= class {};
  globalThis.location ??= { href: "" };
  globalThis.postMessage = (value) => parentPort.postMessage(value);
  parentPort.on("message", (data) => globalThis.onmessage?.({ data }));
}
`;

const urls = new Map<string, string>();

/** Starts `script` on `job`. The function it gives back ends it at once: nothing is heard after. */
export function launch(script: string, job: Job, follow: Follow): () => void {
  let over = false;
  let end = () => {};
  const finish = () => {
    over = true;
    end();
  };
  const hear = (message: FromWorker) => {
    if (over) return;
    if ("said" in message) return follow.said(message.said);
    finish();
    if ("status" in message) follow.ended(message.status);
    else follow.failed(message.failed);
  };
  const broke = (error: unknown) =>
    hear({ failed: error instanceof Error ? error.message : String(error) });

  if (world.Worker) {
    let url = urls.get(script);
    if (!url) {
      url = URL.createObjectURL(new Blob([script], { type: "text/javascript" }));
      urls.set(script, url);
    }
    const worker = new world.Worker(url);
    end = () => worker.terminate();
    worker.onmessage = ({ data }) => hear(data);
    worker.onerror = (event) => {
      event.preventDefault();
      broke(event.message || "the browser could not start it");
    };
    worker.postMessage(job);
  } else {
    // The conformance kit's world is Node's, which has no `Worker`.
    const threads = world.playground?.node?.getBuiltinModule("node:worker_threads") as {
      Worker: new (script: string, options: { eval: true }) => NodeWorker;
    };
    const worker = new threads.Worker(IN_NODE + script, { eval: true });
    end = () => void worker.terminate();
    worker.on("message", (data) => hear(data as FromWorker));
    worker.on("error", broke);
    worker.postMessage(job);
  }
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
