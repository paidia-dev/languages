/**
 * Runs that a worker takes one after the other. For a run that changes what the whole worker shares,
 * such as its `console`, and waits meanwhile: two at the same moment would print into each other.
 */
export function inTurn() {
  let last: Promise<unknown> = Promise.resolve();
  /** Starts `run` when the one before has ended; not at all if `signal` was aborted by then. */
  return <T>(signal: AbortSignal, run: () => Promise<T>): Promise<T> => {
    const mine = last.then(() => {
      signal.throwIfAborted();
      return run();
    });
    last = mine.catch(() => {});
    return mine;
  };
}
