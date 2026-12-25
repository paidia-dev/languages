/**
 * How a program ended, where neither it nor its language says so: one sentence for every language.
 * `what` ended, if not the reader's program: the tool that runs it. Go's runner prints `exit status 3`
 * of its own, and that stays as Go has it.
 */
export const endedWith = (status: number | string, what = "The program"): string =>
  `${what} ended with exit status ${status}.`;

/** What an assembly language says of a program without one. */
export const NO_INSTRUCTION = "There is no instruction to start at.";
