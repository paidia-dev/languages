/**
 * Turns on the worker's one thread. A turn is a task of its own, whose timer is set when the turn
 * before it ends: a message that arrived meanwhile is older than that timer, so the worker reads it
 * first, however many wait for a turn.
 */
const waiting: (() => void)[] = [];
let scheduled = false;

function schedule(): void {
  scheduled = waiting.length > 0;
  if (!scheduled) return;
  setTimeout(() => {
    waiting.shift()?.();
    schedule();
  });
}

/** Runs `work` in the next free turn; undefined, at once and without `work`, if `signal` aborts. */
export const turn = <T>(work: () => T, signal: AbortSignal): Promise<T | undefined> =>
  new Promise((resolve, reject) => {
    const leave = () => {
      waiting.splice(waiting.indexOf(run), 1);
      resolve(undefined);
    };
    const run = () => {
      signal.removeEventListener("abort", leave);
      try {
        resolve(work());
      } catch (error) {
        reject(error);
      }
    };
    if (signal.aborted) return resolve(undefined);
    signal.addEventListener("abort", leave, { once: true });
    waiting.push(run);
    if (!scheduled) schedule();
  });
