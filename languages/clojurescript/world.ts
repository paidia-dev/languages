/**
 * What a program has of the browser that is its own: a console and timers that print and fail into
 * its run and end with it, and `prompt`, which reads its input.
 */
import { consoleOf, type Print } from "../javascript/console.ts";

/** How long a run goes on for what the program left waiting, as in the JavaScript package. */
export const SETTLE_MS = 15_000;

type Handler = (...args: unknown[]) => unknown;

export function newWorld(print: Print, input: string, failed: (error: unknown) => void) {
  const timeouts = new Set<unknown>();
  const intervals = new Set<unknown>();
  const call = (handler: Handler, args: unknown[]) => {
    try {
      handler(...args);
    } catch (error) {
      failed(error);
    }
  };
  const stop = () => {
    for (const id of timeouts) clearTimeout(id as never);
    for (const id of intervals) clearInterval(id as never);
    timeouts.clear();
    intervals.clear();
  };

  const lines = input === "" ? [] : input.replace(/\r?\n$/, "").split(/\r?\n/);

  return {
    given: {
      console: consoleOf(print),
      setTimeout: (handler: Handler, ms?: number, ...args: unknown[]) => {
        const id = setTimeout(() => {
          timeouts.delete(id);
          call(handler, args);
        }, ms);
        timeouts.add(id);
        return id;
      },
      clearTimeout: (id: unknown) => {
        timeouts.delete(id);
        clearTimeout(id as never);
      },
      setInterval: (handler: Handler, ms?: number, ...args: unknown[]) => {
        const id = setInterval(() => call(handler, args), ms);
        intervals.add(id);
        return id;
      },
      clearInterval: (id: unknown) => {
        intervals.delete(id);
        clearInterval(id as never);
      },
      queueMicrotask: (handler: Handler) => queueMicrotask(() => call(handler, [])),
      /** The browser's `prompt`: asks, and answers the next line of the input, null after the last. */
      prompt: (message?: unknown) => {
        if (message !== undefined) print("stdout", `${message}\n`);
        return lines.shift() ?? null;
      },
    },
    /** How many timeouts are still to come. */
    waiting: () => timeouts.size,
    stop,
  };
}
