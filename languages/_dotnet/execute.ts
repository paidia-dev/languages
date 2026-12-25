/**
 * Runs compiled programs, each in a worker of its own (./program-worker.ts) that ends with the run. So
 * nothing of a program is left for the next, and Stop ends one that never ends itself, while the
 * compiler stays.
 */
import type { ProduceContext } from "@paidia/worker";
import { nested } from "../nested.ts";
import type { Ended, Job, Said } from "./program.ts";

export type Execute = (job: Job, context: ProduceContext) => Promise<Ended>;

export async function loadExecute(): Promise<Execute> {
  const files = ["program.js", "dotnet.js"].map(async (file) => (await fetch(file)).blob());
  const start = await nested(new Blob(await Promise.all(files), { type: "text/javascript" }));

  return async (job, { emit, print, signal }) => {
    signal.throwIfAborted();
    const worker = start();
    let notes = 0;
    try {
      return await new Promise<Ended>((resolve, reject) => {
        const stop = () => reject(signal.reason);
        const fail = (why: string) => reject(new Error(`The program's worker failed: ${why}`));
        signal.addEventListener("abort", stop, { once: true });
        worker.listen(
          (said: Said) => {
            if (signal.aborted) return;
            if ("printed" in said) for (const { stream, text } of said.printed) print(stream, text);
            else if ("note" in said) {
              // Its `id` keeps it apart from what the program printed.
              const data = { stream: "stderr", text: said.note };
              emit([{ kind: "text/x-ansi", id: `note-${++notes}`, data }]);
            } else if ("failed" in said) fail(said.failed);
            else resolve(said);
          },
          (message) => fail(message || "the browser did not start it"),
        );
        worker.send(job);
      });
    } finally {
      worker.end();
    }
  };
}
