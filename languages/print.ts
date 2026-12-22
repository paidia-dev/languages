/**
 * Sends what a program prints while it runs, for run workers. The page draws
 * each piece as a block of its own, so a piece ends with a line. The first 200
 * lines go out at once, and one more for each 40 ms after that; the others wait
 * for the next one that may go, or for `flush`. So a program that then prints
 * nothing more and does not end has shown all but the last lines of a longer
 * burst, and a line it did not finish.
 */
import type { Item } from "@paidia/protocol";

export type Stream = "stdout" | "stderr";

const BURST = 200;
const WAIT_MS = 40;
/** Text longer than this goes out before its line ends. */
const LONG_LINE = 1 << 16;

export function printer(emit: (items: Item[]) => void, burst = BURST) {
  let pending = "";
  let of: Stream = "stdout";
  /** Where the last whole line ends in `pending`. */
  let lines = 0;
  /** How many pieces may go out now, counted at `counted`. */
  let allowed = burst;
  let counted = performance.now();

  const count = () => {
    const now = performance.now();
    allowed = Math.min(burst, allowed + (now - counted) / WAIT_MS);
    counted = now;
    return allowed;
  };
  const send = (length: number) => {
    if (length === 0) return;
    const text = pending.slice(0, length);
    pending = pending.slice(length);
    lines = 0;
    allowed = Math.max(0, count() - 1);
    emit([{ kind: "text/x-ansi", data: { stream: of, text } }]);
  };
  const flush = () => send(pending.length);

  return {
    print(stream: Stream, text: string) {
      if (stream !== of) flush();
      of = stream;
      const end = text.lastIndexOf("\n") + 1;
      if (end > 0) lines = pending.length + end;
      pending += text;
      if (pending.length > LONG_LINE) flush();
      else if (lines > 0 && count() >= 1) send(lines);
    },
    /** Sends the rest: call it when the program has ended. */
    flush,
  };
}
