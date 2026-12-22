/**
 * Rzk, built for WebAssembly by GHC's WebAssembly backend (haskell/Main.hs says what it exports).
 * Used by the two workers (./check.ts, ./lsp.ts).
 *
 * A run gets an instance of its own: starting one takes a few milliseconds, and nothing of a run is
 * left for the next, also after an error, a full memory or a stop.
 *
 * GHC's scheduler works in callbacks of the event loop. An error in one of them would reach the
 * worker, which other playgrounds share, so each is caught here and ends the instance alone.
 */
import { ConsoleStdout, File, OpenFile, PreopenDirectory, WASI } from "@bjorn3/browser_wasi_shim";
import glue from "rzk-jsffi";

/** A file for Rzk: its path and its text. */
export type Source = [path: string, text: string];

/** A binding or a tope at a hole: `name : type`, and whether the hole can use it. */
interface Entry {
  name: string;
  type: string;
  modality: string;
  locks: string;
  accessible: boolean;
}

export interface Hole {
  name: string | null;
  goal: string;
  shape: { binder: string; tope: string } | null;
  termVars: Entry[];
  cubeVars: Entry[];
  topeInfo: { tope: string; modality: string; locks: string; accessible: boolean }[];
}

/** A diagnostic as `rzk typecheck --json` writes it; lines and columns count from 1, in code points. */
export interface Found {
  severity: "error" | "warning" | "information" | "hint";
  code: string;
  location: { file: string | null; line: number | null; column: number | null } | null;
  message: string;
  hole: Hole | null;
}

/** What a checker found, a file that does not parse, or why Rzk stopped. */
export type Answer =
  | { diagnostics: Found[] }
  | { parse: { file: string; message: string } }
  | { stopped: string };

interface Exports {
  check(files: string): Promise<string>;
  draw(files: string): Promise<string>;
  start(): Promise<void>;
  handleMessage(message: string): Promise<void>;
}

export async function loadRzk(): Promise<WebAssembly.Module> {
  try {
    return await WebAssembly.compileStreaming(fetch("rzk.wasm"));
  } catch {
    // Served with another type than application/wasm: compile the bytes.
    return WebAssembly.compile(await (await fetch("rzk.wasm")).arrayBuffer());
  }
}

/** The exports that the glue calls from callbacks: the scheduler, a promise's end, a finalizer. */
const CALLBACKS = [
  "rts_schedulerLoop",
  "rts_promiseResolveUnit",
  "rts_promiseReject",
  "rts_freeStablePtr",
];

/** Why an instance ended: from the error, and from what GHC's runtime wrote before it. */
export function reason(error: unknown, runtime = ""): string {
  const text = runtime || String((error as { message?: unknown } | null)?.message ?? error);
  // Code 4 is the runtime's for a full heap (`HeapExhausted` in its RtsAPI.h).
  if (/Return code \(4\)|heap overflow|out of memory|memory access|allocation/i.test(text))
    return "it needs more memory than it may use";
  return text.split("\n")[0] ?? text;
}

/**
 * Starts an instance. `log` gets each line it writes to standard error, `post` each message of its
 * language server; `ended` is told once why, if it stops by an error. `stop()` ends it: nothing of it
 * runs after that.
 */
export async function instantiate(
  module: WebAssembly.Module,
  root: Map<string, File>,
  log: (line: string) => void,
  ended: (why: string) => void,
  post: (message: string) => void = () => {},
): Promise<{ exports: Exports; stop: () => void }> {
  let live = true;
  let runtime = "";
  const end = (why: unknown) => {
    if (!live) return;
    live = false;
    ended(reason(why, runtime));
  };
  const wasi = new WASI(
    ["rzk"],
    // The runtime's options, which it reads from here: 512 MB of heap, past which it ends.
    ["GHCRTS=-M512m"],
    [
      new OpenFile(new File([])),
      ConsoleStdout.lineBuffered(() => {}),
      ConsoleStdout.lineBuffered((line) => {
        if (line.startsWith("rzk: ")) runtime ||= line.slice(5);
        else if (live) log(line);
      }),
      new PreopenDirectory("/", root),
    ],
    { debug: false },
  );
  const exports: Record<string, unknown> = {
    rzkPost: (message: string) => {
      if (live) post(message);
    },
  };
  const instance = await WebAssembly.instantiate(module, {
    ghc_wasm_jsffi: glue(exports),
    wasi_snapshot_preview1: wasi.wasiImport as WebAssembly.ModuleImports,
  });
  Object.assign(exports, instance.exports);
  // What the glue calls from callbacks of the event loop.
  for (const name of CALLBACKS) {
    const call = instance.exports[name] as ((...args: unknown[]) => void) | undefined;
    exports[name] = (...args: unknown[]) => {
      if (!live) return;
      try {
        call?.(...args);
      } catch (error) {
        end(error);
      }
    };
  }
  wasi.initialize(instance);
  return {
    exports: instance.exports as unknown as Exports,
    stop: () => {
      live = false;
    },
  };
}

/** Checks (`check`) or draws (`draw`) the files, in their order. `log` gets the lines Rzk writes. */
export async function run(
  module: WebAssembly.Module,
  what: "check" | "draw",
  files: Source[],
  log: (line: string) => void,
  signal?: AbortSignal,
): Promise<Answer> {
  let ended!: (why: string) => void;
  const end = new Promise<Answer>((resolve) => {
    ended = (why) => resolve({ stopped: why });
  });
  const { exports, stop } = await instantiate(module, new Map(), log, ended);
  signal?.addEventListener("abort", () => ended("stopped"), { once: true });
  try {
    const answer = exports[what](JSON.stringify(files)).then(
      (json) => JSON.parse(json) as Answer,
      (error: unknown): Answer => ({ stopped: reason(error) }),
    );
    return await Promise.race([answer, end]);
  } catch (error) {
    return { stopped: reason(error) };
  } finally {
    stop();
  }
}
