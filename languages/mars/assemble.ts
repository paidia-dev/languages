/** Assembles a text with the simulator's own assembler: the program, or what is wrong and where. */
import type { Range } from "@paidia/protocol";
import type { Dialect } from "./dialect.ts";
import { explain } from "./messages.ts";
import { mask, statementOn } from "./scan.ts";
import type { AssembleError, Program, Simulator } from "./simulator.ts";

export interface Problem {
  range: Range;
  /** An error or a warning. */
  severity: 1 | 2;
  message: string;
}

export interface Assembled {
  /** In the text's order. */
  problems: Problem[];
  /** Absent if there is an error. It holds until the same simulator gets another one. */
  program?: Program;
}

/** What a message is about: the word it quotes, if that stands on the line, else the statement. */
function place(text: string, { message, sourceLine, sourceColumn }: AssembleError): Range {
  const line = Math.max(0, sourceLine - 1);
  const source = mask(text, "comments").split("\n")[line] ?? "";
  // The column counts in the line as `.eqv` and macros left it.
  const quoted =
    /^(?:Symbol |label )?"([^"\s]+)"/.exec(message)?.[1] ??
    /\nInvalid language element: (\S+)$/.exec(message)?.[1] ??
    /does not recognize the (\S+) directive\.$/.exec(message)?.[1];
  if (quoted) {
    const at = source.startsWith(quoted, sourceColumn - 1)
      ? sourceColumn - 1
      : source.indexOf(quoted);
    if (at >= 0)
      return {
        start: { line, character: at },
        end: { line, character: at + quoted.length },
      };
  }
  return statementOn(text, line).range;
}

const outcome = (program: Program): AssembleError[] => {
  try {
    return Array.from(program.assemble().errors);
  } catch (error) {
    const message = `The assembler failed: ${(error as Error).message}`;
    return [{ isWarning: false, message, sourceLine: 1, sourceColumn: 0 }];
  }
};

export function assemble(simulator: Simulator, dialect: Dialect, text: string): Assembled {
  dialect.prepare(simulator);
  const program = dialect.make(simulator, text);
  const said = outcome(program);
  const key = ({ sourceLine, message }: AssembleError) => `${sourceLine} ${message}`;

  // The errors that another program does not have, if it has no other.
  let gone = new Set<string>();
  let advice = "";
  if (said.some((error) => !error.isWarning)) {
    const other = dialect.other?.(simulator, text);
    if (other) {
      const errors = said.filter((error) => !error.isWarning).map(key);
      const left = new Set(
        outcome(other.program)
          .filter((e) => !e.isWarning)
          .map(key),
      );
      if ([...left].every((one) => errors.includes(one))) {
        gone = new Set(errors.filter((one) => !left.has(one)));
        ({ advice } = other);
      }
    }
  }

  const problems = new Map<string, Problem>();
  const add = (problem: Problem) =>
    problems.set(`${problem.range.start.line} ${problem.message}`, problem);
  for (const error of said) {
    const message = gone.has(key(error))
      ? `This is for 64 bits: ${advice}`
      : explain(error.message, statementOn(text, Math.max(0, error.sourceLine - 1)).text, dialect);
    add({ range: place(text, error), severity: error.isWarning ? 2 : 1, message });
  }
  for (const { line, message } of dialect.refuse(text))
    add({ range: statementOn(text, line).range, severity: 1, message });

  const sorted = [...problems.values()].sort((a, b) => a.range.start.line - b.range.start.line);
  return sorted.some(({ severity }) => severity === 1)
    ? { problems: sorted }
    : { problems: sorted, program };
}
