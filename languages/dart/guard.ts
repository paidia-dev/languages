/**
 * Lets Dart's compiler and language server fail without their worker. A text nested very deep
 * overflows the browser's stack in them, which Dart cannot catch: what was under way never ends, and
 * the error would end the worker, and with it the runs of every playground.
 *
 * Dart goes on by timers and microtasks only, and these are watched here. After an error nothing that
 * the instance scheduled runs any more, and `failed` is told, to start another. A worker has one
 * instance at a time.
 */
const scope = globalThis as unknown as {
  queueMicrotask(task: () => void): void;
  setTimeout(task: () => void, ms?: number): number;
};
const { queueMicrotask, setTimeout } = scope;

/** Ends the worker with an error: the host starts it again. */
export const end = (error: unknown): void =>
  queueMicrotask(() => {
    throw error;
  });

let life = 0;
let failed: (error: unknown) => void = end;

const run = (task: () => void, mine: number): void => {
  if (mine !== life) return;
  try {
    task();
  } catch (error) {
    life++;
    failed(error);
  }
};
scope.queueMicrotask = (task) => {
  const mine = life;
  queueMicrotask(() => run(task, mine));
};
scope.setTimeout = (task, ms) => {
  const mine = life;
  return setTimeout(() => run(task, mine), ms);
};

/**
 * Begins an instance: `told` hears of the error that ends it. Answers what calls the instance: a
 * call does nothing once it has ended.
 */
export function begin(told: (error: unknown) => void): (call: () => void) => void {
  const mine = ++life;
  failed = told;
  return (call) => run(call, mine);
}

/** An error in the reader's words, if it is of the stack: each browser has its own. */
export const reason = (error: unknown): string =>
  /call stack|recursion/i.test(String(error))
    ? "the program is nested too deep for this browser's stack"
    : String(error);
