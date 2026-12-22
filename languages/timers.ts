/**
 * The timers of a program that was compiled to JavaScript. While the program waits, in a `sleep`,
 * say, its `main` has returned: so its run lasts until none of its timers is left, as under Node.js.
 */
type Timer = ReturnType<typeof setTimeout>;

/** Functions for the program in place of the worker's own; `signal` ends its waits. */
export function programTimers(signal: AbortSignal) {
  const { setTimeout, clearTimeout } = globalThis;
  const left = new Set<Timer>();
  /** Whether `main` has returned: before that, the run goes on without a timer too. */
  let returned = false;
  let resolve = () => {};
  let reject: (error: unknown) => void = () => {};
  const ended = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  ended.catch(() => {});

  /** Drops what is left. */
  const stop = () => {
    for (const timer of left) clearTimeout(timer);
    left.clear();
  };
  const fail = (error: unknown) => {
    stop();
    reject(error);
  };
  signal.addEventListener("abort", () => fail(signal.reason), { once: true });
  /** Ends the run if nothing is left once the program's promises have gone on too. */
  const look = () => {
    if (!returned) return;
    setTimeout(() => {
      if (left.size === 0) resolve();
    });
  };

  return {
    setTimeout(task: (...args: unknown[]) => void, ms?: number, ...args: unknown[]): Timer {
      const timer = setTimeout(() => {
        left.delete(timer);
        try {
          task(...args);
        } catch (error) {
          fail(error);
        }
        look();
      }, ms);
      left.add(timer);
      return timer;
    },
    clearTimeout(timer: Timer): void {
      clearTimeout(timer);
      if (left.delete(timer)) look();
    },
    /** For once `main` has returned: resolves when no timer is left, rejects with what one threw. */
    over(): Promise<void> {
      returned = true;
      look();
      return ended;
    },
    stop,
  };
}
