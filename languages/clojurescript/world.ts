/**
 * What a program has of the browser that is the run's: a console and timers that print and fail
 * into it, and `prompt`, which reads its input.
 */
import { consoleOf, type Out } from "../javascript/console.ts";

type Handler = (...args: unknown[]) => unknown;

export interface Run {
  out: Out;
  /** The lines of the input that the program has not read. */
  lines: string[];
  /** Hears of a `prompt` that has no line left. */
  atEnd?(): void;
  /** The text of one of ClojureScript's own values; any other as it is. */
  printed(value: unknown): unknown;
  failed(error: unknown): void;
}

export function newWorld({ out, lines, atEnd, printed, failed }: Run) {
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
      console: consoleOf(out, printed),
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
        if (message !== undefined) out.print("stdout", `${message}\n`);
        if (lines.length === 0) atEnd?.();
        return lines.shift() ?? null;
      },
    },
    /** How many timeouts are still to come, and how many intervals are set. */
    timeouts: () => timeouts.size,
    intervals: () => intervals.size,
  };
}
