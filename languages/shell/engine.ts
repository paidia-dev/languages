/**
 * Bashkit, a reimplementation of Bash and the usual tools in Rust, built for WebAssembly
 * (engine/, modules/languages/shell.nix). wasm-bindgen's glue comes first in the worker's
 * script, wrapped as `shellGlue` (build.ts): each call is a fresh copy of it, so each run
 * gets an instance of its own and nothing of an earlier one.
 */
import type { Entry } from "./files.ts";

/** What wasm-bindgen's glue offers: its initialiser, and the crate's functions on it. */
interface Glue {
  (options: { module_or_path: WebAssembly.Module }): Promise<unknown>;
  run(
    script: string,
    name: string,
    args: string[],
    stdin: string,
    files: string[],
    emit: (stdout: Uint8Array, stderr: Uint8Array) => void,
  ): Promise<string>;
  commands(): string;
}

/** What the glue schedules its work with, in place of the globals of those names. */
type Schedule = [
  queueMicrotask: (task: () => void) => void,
  setTimeout: (task: () => void, ms?: number) => unknown,
];

declare const shellGlue: (...schedule: Schedule) => Glue;

/**
 * An instance of the shell. A trap in WebAssembly (the stack is full) leaves the promise of a run
 * pending, as the glue polls it from a task of its own: `failed` hears what such a task throws.
 * Once `signal` aborts, no task of it runs any more.
 */
async function instance(
  module: WebAssembly.Module,
  failed: (error: unknown) => void,
  signal?: AbortSignal,
) {
  const guarded = (task: () => void) => () => {
    if (signal?.aborted) return;
    try {
      task();
    } catch (error) {
      failed(error);
    }
  };
  const glue = shellGlue(
    (task) => queueMicrotask(guarded(task)),
    (task, ms) => setTimeout(guarded(task), ms),
  );
  await glue({ module_or_path: module });
  return glue;
}

export interface Script {
  text: string;
  /** `$0`, and the name in the shell's messages. */
  name: string;
  args: string[];
  stdin: string;
  /** Files in the script's directory when it starts. */
  files: { name: string; text: string }[];
}

export type Outcome =
  | { status: number; files: Entry[] }
  /** Why the shell ended the run itself: a limit of its own, or a crash. */
  | { stopped: string };

/**
 * Runs `script`; `emit` gets what it writes, in order, as it writes it. Runs that overlap (one
 * sleeps) share nothing. When `signal` aborts, a script that sleeps ends there, and the promise is
 * rejected.
 */
export function run(
  module: WebAssembly.Module,
  script: Script,
  emit: (stream: "stdout" | "stderr", text: string) => void,
  signal?: AbortSignal,
): Promise<Outcome> {
  const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };
  const send = (stream: "stdout" | "stderr", bytes: Uint8Array) => {
    if (bytes.length > 0) emit(stream, decoders[stream].decode(bytes, { stream: true }));
  };
  const { text, name, args, stdin } = script;
  const files = script.files.flatMap((f) => [f.name, f.text]);
  return new Promise((resolve, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
    const failed = (error: unknown) => {
      const why = String(error);
      if (/call stack|recursion/i.test(why)) resolve({ stopped: "calls nested too deep" });
      else if (why.includes("out of memory")) resolve({ stopped: "out of memory" });
      else resolve({ stopped: `the shell crashed: ${why}` });
    };
    instance(module, failed, signal)
      .then((glue) =>
        glue.run(text, name, args, stdin, files, (stdout, stderr) => {
          send("stdout", stdout);
          send("stderr", stderr);
        }),
      )
      .then((json) => {
        // A character that the end cut short.
        for (const stream of ["stdout", "stderr"] as const) {
          const rest = decoders[stream].decode();
          if (rest !== "") emit(stream, rest);
        }
        resolve(JSON.parse(json) as Outcome);
      })
      .catch(reject);
  });
}

/** The names of the commands a script can call. */
export async function commands(module: WebAssembly.Module): Promise<string[]> {
  const glue = await instance(module, () => {});
  return glue.commands().split("\n");
}
