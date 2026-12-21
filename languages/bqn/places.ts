/**
 * The places in an error as CBQN prints it, which are the only form it gives them in:
 *
 *     Error: Undefined identifier
 *     main.bqn:3:
 *       b←aa+1
 *         ^^
 */
import type { Range } from "@paidia/protocol";

/** A line of the program, from 0, and columns of it in code points. */
export interface Place {
  line: number;
  from: number;
  to: number;
}

/** Every place in `file`, the innermost call's first. */
export function places(report: string, file: string): Place[] {
  const lines = report.split("\n");
  return lines.flatMap((line, i) => {
    const number = line.startsWith(`${file}:`)
      ? /^(\d+):$/.exec(line.slice(file.length + 1))
      : null;
    const marks = /^ {2}([ \t]*)(\^*)$/.exec(lines[i + 2] ?? "");
    if (!number || !marks) return [];
    const from = (marks[1] ?? "").length;
    // An error at the end of a line has no mark.
    return [{ line: Number(number[1]) - 1, from, to: from + (marks[2] ?? "").length }];
  });
}

/** A place as a range of `text`, whose columns are UTF-16 units; none if it lies before it. */
export function rangeOf(place: Place, text: string, hidden = 0): Range | undefined {
  const line = place.line - hidden;
  const source = text.split("\n")[line];
  if (source === undefined) return undefined;
  const column = (points: number) => [...source].slice(0, points).join("").length;
  const [from, to] = [column(place.from), column(Math.max(place.to, place.from + 1))];
  // At least one character, before the end of a line if there is none after.
  const start = from === to ? Math.max(0, from - 1) : from;
  return { start: { line, character: start }, end: { line, character: to } };
}
