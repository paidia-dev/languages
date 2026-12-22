/**
 * Runs compiled programs, each in a worker of its own (./program.ts), which ends with the run. So
 * one that never ends is stopped with its worker, and the compiler stays warm. The next run's
 * worker is started once a run has ended, while the reader looks at the output.
 */
import { nested } from "../nested.ts";
import type { Job, Print, Said, Stream } from "./program.ts";

export type Ended = Exclude<Said, Print[]>;

export type Execute = (
  job: Job,
  print: (stream: Stream, text: string) => void,
  signal: AbortSignal,
) => Promise<Ended>;

export async function loadExecute(): Promise<Execute> {
  const start = await nested(await (await fetch("program.js")).blob());
  let spare: ReturnType<typeof start> | undefined = start();

  return async (job, print, signal) => {
    const worker = spare ?? start();
    spare = undefined;
    try {
      return await new Promise<Ended>((resolve, reject) => {
        const stop = () => reject(new Error("The run was stopped"));
        signal.addEventListener("abort", stop, { once: true });
        worker.listen(
          (said: Said) => {
            // What the worker sent before it was ended can still come, and `print` would throw.
            if (signal.aborted) return;
            if (Array.isArray(said)) for (const { stream, text } of said) print(stream, text);
            else resolve(said);
          },
          (message) =>
            resolve({
              error: message
                ? `The program's worker failed: ${message}`
                : "The browser started no worker for the program.",
              trace: "",
            }),
        );
        worker.send(job);
      });
    } finally {
      worker.end();
      spare ??= start();
    }
  };
}
