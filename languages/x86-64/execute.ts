/**
 * Runs a machine (machine.ts) to its end in slices, so that the worker hears the
 * host between two of them: Stop, or another document's run. A program that does
 * not end is stopped after `MAX_MS`, and one that prints without an end after
 * `MAX_OUTPUT`, before the host's own limits: those would end the worker, and with
 * it the registers and the other documents' runs.
 */
import type { End, Machine } from "./machine.ts";

/** How long a program runs, without its waits for input. */
export const MAX_MS = 20_000;
/** How long it computes between two sends of what it printed. */
const SLICE_MS = 40;

/**
 * How much a program prints, in characters as JSON has them. The host takes 32 Mi of a run, and
 * 20,000 items: a change of the stream begins a new one, which counts as `PIECE` characters.
 */
export const MAX_OUTPUT = 24 << 20;
const PIECE = 1500;
/** The characters that are counted at once. */
const PART = 1 << 16;

/** How a program ended, or why it did not. */
export type Outcome = End | { by: "time" } | { by: "output" } | { by: "stopped" };

/** The beginning of `text` that fits into `room` characters of JSON, and how many all that is. */
function fitting(text: string, room: number): { shown: string; size: number } {
  let size = 0;
  for (let at = 0; at < text.length; at += PART) {
    size += JSON.stringify(text.slice(at, at + PART)).length - 2;
    if (size > room) return { shown: text.slice(0, at), size };
  }
  return { shown: text, size };
}

export type Stream = "stdout" | "stderr";

/** Where a program's input comes from and what it prints goes to. */
export interface Console {
  read(): Promise<string | null>;
  print(stream: Stream, text: string): void;
  signal: AbortSignal;
}

/** Those who wait for their turn: runs of several documents take it one after the other. */
const waiting: (() => void)[] = [];
const next = () => waiting.shift()?.();
const channel = new MessageChannel();
channel.port1.onmessage = next;

/** Lets the worker take its messages. A timer would wait 4 ms. */
const turn = () =>
  new Promise<void>((resolve) => {
    waiting.push(resolve);
    channel.port2.postMessage(null);
  });

/** Waits `ms`, or until the reader stops the program. */
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });

/**
 * With `step` it runs an instruction at a time, or a part of one that repeats itself, and is given up, as `stopped`,
 * where that says false.
 */
export async function execute(
  machine: Machine,
  io: Console,
  step?: () => boolean,
): Promise<Outcome> {
  const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };
  let left = MAX_MS;
  let room = MAX_OUTPUT;
  let last: Stream | undefined;
  let turned = performance.now();
  for (;;) {
    if (step && !step()) return { by: "stopped" };
    const start = performance.now();
    const pause = step ? machine.run(0, 1) : machine.run(start + Math.min(SLICE_MS, left));
    for (const { stream, bytes } of machine.printed()) {
      if (stream !== last) room -= PIECE;
      last = stream;
      const { shown, size } = fitting(decoders[stream].decode(bytes, { stream: true }), room);
      io.print(stream, shown);
      room -= size;
      if (room < 0) break;
    }
    if (room < 0) return { by: "output" };
    if (pause === undefined) {
      if (!step || performance.now() - turned > SLICE_MS) {
        await turn();
        turned = performance.now();
      }
    } else if (pause !== "input" && "sleep" in pause) {
      await sleep(Math.min(pause.sleep, left), io.signal);
      if (pause.sleep <= left) machine.wake();
    }
    // The time of a wait for input is not the program's; that of a sleep and of another's turn is.
    left -= performance.now() - start;
    if (pause === "input") {
      const line = await io.read();
      if (line === null) machine.close();
      else machine.type(`${line}\n`);
    } else if (pause && "by" in pause) {
      // The beginning of a character that never got its end.
      for (const stream of ["stdout", "stderr"] as const) {
        const rest = decoders[stream].decode();
        if (rest) io.print(stream, rest);
      }
      return pause;
    }
    if (io.signal.aborted) return { by: "stopped" };
    if (left <= 0) return { by: "time" };
  }
}
