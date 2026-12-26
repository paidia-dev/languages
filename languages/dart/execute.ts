/**
 * Runs compiled programs, each in a worker of its own (./program.ts), which ends with the run. So
 * one that never ends is stopped with its worker, and the compiler stays warm. The next run's
 * worker is started once a run has ended, while the reader looks at the output.
 */
import type { Printed } from "../gather.ts";
import { nested } from "../nested.ts";
import type { Job, Said } from "./program.ts";

export type Ended = Exclude<Said, Printed[] | "at end">;

export type Execute = (
  job: Job,
  print: (stream: Printed["stream"], text: string) => void,
  signal: AbortSignal,
  /** Hears that the program read its input, and there is none. */
  atEnd: () => void,
) => Promise<Ended>;

export async function loadExecute(): Promise<Execute> {
  const start = await nested(await (await fetch("program.js")).blob());
  let spare: ReturnType<typeof start> | undefined = start();

  return async (job, print, signal, atEnd) => {
    const worker = spare ?? start();
    spare = undefined;
    try {
      return await new Promise<Ended>((resolve, reject) => {
        const stop = () => reject(new Error("The run was stopped"));
        signal.addEventListener("abort", stop, { once: true });
        worker.listen(
          (said: Said) => {
            // What the worker sent before it was ended can still come; `print` drops it.
            if (Array.isArray(said)) for (const { stream, text } of said) print(stream, text);
            else if (said === "at end") atEnd();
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
