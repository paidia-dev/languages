/**
 * What the adapters do about a command that a language server does not come to the end of. A cancel ends
 * the request and not the check, which goes on or never ends, and a server that is told the text again
 * computes it again. So after Stop the server has the document up to that command, and has all of it once the
 * reader runs it or edits it.
 */
import type { Position, Range } from "@paidia/protocol";

/**
 * How long after Stop (ms) a check may still end by itself, and a newer run may ask for it: a page that
 * runs again cancels the older run first.
 */
export const STOP_GRACE = 250;

/** The answer about a place after the command at which the reader stopped the check. */
export const NOT_CHECKED = "The check was stopped before this place. Run checks the text again.";

const offset = (text: string, { line, character }: Position): number =>
  text.split("\n", line).reduce((sum, one) => sum + one.length + 1, 0) + character;

export function position(text: string, at: number): Position {
  const lines = text.slice(0, at).split("\n");
  return { line: lines.length - 1, character: (lines.at(-1) ?? "").length };
}

/** Where the command begins whose check begins at `place`: a server may count the space before it. */
const start = (text: string, place: Position): number => {
  const from = Math.min(offset(text, place), text.length);
  return from + (/^\s*/.exec(text.slice(from))?.[0].length ?? 0);
};

/** How long a server may say nothing after Stop (ms) before it is ended and another one started. */
export const SILENCE = 1000;

/** The command that a server is at, from its start to the end of its first line. */
export function commandAt(text: string, place: Position): Range {
  const from = start(text, place);
  const line = text.indexOf("\n", from);
  return { start: position(text, from), end: position(text, line < 0 ? text.length : line) };
}

/** `text` before the command that a server is at, and from it on. */
export const upTo = (text: string, place: Position): string => text.slice(0, start(text, place));
export const from = (text: string, place: Position): string => text.slice(start(text, place));

/**
 * Whether an edit, `old` to `text`, changes the command that a server is at, or something before it. `next`
 * matches where another command begins. An edit further on leaves the command to its end.
 */
export function reaches(old: string, text: string, place: Position, next: RegExp): boolean {
  const from = start(old, place);
  let same = 0;
  while (same < old.length && same < text.length && old[same] === text[same]) same++;
  return same <= from || !next.test(old.slice(from, same));
}
