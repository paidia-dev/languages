/**
 * The places in an error as CBQN prints it, which are the only form it gives them in:
 *
 *     Error: Undefined identifier
 *     main.bqn:3:
 *       b←aa+1
 *         ^^
 */
import type { Range } from "@paidia/protocol";
import type { Diagnostic, Position } from "@paidia/worker";
import { plain, type Token, tokens } from "./tokens.ts";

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

/** Where the token `at` starts and ends in `text`. */
export function rangeAt(text: string, at: Pick<Token, "start" | "text">): Range {
  const position = (offset: number): Position => {
    const before = text.slice(0, offset);
    return {
      line: before.split("\n").length - 1,
      character: offset - (before.lastIndexOf("\n") + 1),
    };
  };
  return { start: position(at.start), end: position(at.start + at.text.length) };
}

/**
 * An error as a mark in `text`, at the innermost place there. CBQN read `others` lines before the
 * text, and the reader does not see its first `hidden` ones: an error only in those has no mark.
 */
export function diagnostic(
  { message, places: found }: { message: string; places: Place[] },
  text: string,
  others = 0,
  hidden = 0,
): Diagnostic | undefined {
  const seen = (range: Range | undefined) => range !== undefined && range.start.line >= hidden;
  // An unknown system value has no place: the message names it.
  const [named] = /•\S+/u.exec(message) ?? [];
  const ranges =
    found.length > 0
      ? found.map((p) => rangeOf(p, text, others))
      : tokens(text)
          .filter((t) => named && t.type === "name" && plain(t.text) === plain(named))
          .map((t) => rangeAt(text, t));
  const start = { line: hidden, character: 0 };
  const range =
    ranges.length > 0 ? ranges.find(seen) : { start, end: { line: hidden, character: 1 } };
  return range && { range, severity: 1, source: "bqn", message };
}
