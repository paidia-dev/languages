/**
 * What a program has of the browser that is the run's: a console and timers that print and fail
 * into it, and `prompt`, which reads its input.
 */
import { consoleOf, type Print } from "../javascript/console.ts";

type Handler = (...args: unknown[]) => unknown;

/** `lines` are those of the input that the program has not read. */
export function newWorld(print: Print, lines: string[], failed: (error: unknown) => void) {
  const timeouts = new Set<unknown>();
  const intervals = new Set<unknown>();
  const call = (handler: Handler, args: unknown[]) => {
    try {
      handler(...args);
    } catch (error) {
      failed(error);
    }
  };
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
    /** How many timeouts are still to come, and how many intervals are set. */
    timeouts: () => timeouts.size,
    intervals: () => intervals.size,
  };
}
