/**
 * Runs the reader's program in a worker of its own (./program-worker.ts), made for the run and
 * ended with it. So a run shares nothing with another, whatever the program does, and Stop ends
 * one that never returns without the compiler's worker noticing.
 */
import { nested } from "../nested.ts";
import type { Program, Report, Stream } from "./program.ts";

/** A program's end: how, and why if it failed. */
export interface End {
  status: "ok" | "error";
  crash?: string;
}

export type Execute = (
  program: Program,
  print: (stream: Stream, text: string) => void,
  signal: AbortSignal,
  /** Hears of a read that finds the input at its end. */
  atEnd: () => void,
) => Promise<End>;

/** `scripts` are the worker's: `chez.js` and `program.js`. */
export async function loadExecute(scripts: string[]): Promise<Execute> {
  const start = await nested(new Blob(scripts, { type: "text/javascript" }));
  return async (program, print, signal, atEnd) => {
    const worker = start();
    try {
      return await new Promise<End>((resolve) => {
        const stop = () => resolve({ status: "error" });
        if (signal.aborted) stop();
        signal.addEventListener("abort", stop, { once: true });
        worker.listen(
          (report: Report) => {
            if (report === "at end") atEnd();
            else if ("stream" in report) print(report.stream, report.text);
            else resolve({ status: report.end, ...(report.crash && { crash: report.crash }) });
          },
          (why) =>
            resolve({
              status: "error",
              crash: why
                ? `The browser ended the program: ${why}`
                : "The browser started no worker for the program.",
            }),
        );
        worker.send(program);
      });
    } finally {
      worker.end();
    }
  };
}
