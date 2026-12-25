/**
 * How often a program may send what it prints, where the framework's `print()` cannot count for it: in a
 * worker of the program's own, which posts to the run's worker, and for items with an `id`. The rule is
 * `print()`'s: so many writes go as they come, and each `HOLD_MS` earns one more. So a loop that prints
 * without end does not send faster than the other side reads, and a program that prints much and then
 * computes still shows each line as it prints it.
 */

export interface Printed {
  stream: "stdout" | "stderr";
  text: string;
}

const HOLD_MS = 40;
/**
 * How many messages a worker posts at once. The run's worker is free to read them, and prints them by the
 * framework's own count. So they are more than its 500: a program that computes for ever after them has
 * shown them all.
 */
const QUICK_POSTS = 10_000;

/** The browser's own: a program may put others in their place. */
const { setTimeout, clearTimeout } = globalThis;

/** Whether a write may go now, which then is taken off: `quick` of them, and those earned since. */
export function allowance(quick: number): () => boolean {
  let left = quick;
  let counted = performance.now();
  return () => {
    const now = performance.now();
    left = Math.min(quick, left + (now - counted) / HOLD_MS);
    counted = now;
    if (left < 1) return false;
    left--;
    return true;
  };
}

export interface Gatherer<T> {
  add(one: T): void;
  /** Sends all that waits, now: before a program waits or sleeps, and before anything else is sent. */
  flush(): void;
}

/**
 * `send` gets what was added since it was last called, in its order. What may not go yet waits for the next
 * that may, or for a timer once the program lets go of the thread. `join` may take one into the last
 * that waits, and then gives true.
 */
export function gather<T>(
  send: (all: T[]) => void,
  join: (last: T, one: T) => boolean = () => false,
): Gatherer<T> {
  const may = allowance(QUICK_POSTS);
  let held: T[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (held.length === 0) return;
    const all = held;
    held = [];
    send(all);
  };
  const due = () => {
    timer = undefined;
    if (may()) flush();
    else timer = setTimeout(due, HOLD_MS);
  };
  return {
    add(one) {
      const last = held.at(-1);
      if (last === undefined || !join(last, one)) held.push(one);
      if (may()) flush();
      else timer ??= setTimeout(due, HOLD_MS);
    },
    flush,
  };
}

/** What a program prints: one text until the stream changes. */
export function gatherPrints(send: (printed: Printed[]) => void) {
  const { add, flush } = gather<Printed>(send, (last, { stream, text }) => {
    if (last.stream !== stream) return false;
    last.text += text;
    return true;
  });
  return {
    print: (stream: Printed["stream"], text: string): void => {
      if (text !== "") add({ stream, text });
    },
    flush,
  };
}
