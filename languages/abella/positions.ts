/** Stepping through the commands of a document. Pure, so that unit tests import it. */
import type { Position } from "@paidia/protocol";

export const START: Position = { line: 0, character: 0 };

/** Whether `a` comes before `b`; the same position is not before itself. */
export const before = (a: Position, b: Position): boolean =>
  a.line < b.line || (a.line === b.line && a.character < b.character);

/**
 * Where the checked text ends after a step: `next` is the first of `ends` after `from`,
 * `previous` the last before it, and a place the last at or before it. The start of the document
 * when there is none; `from` itself when `next` finds none. `ends` are where the commands end.
 */
export function stepTarget(
  ends: readonly Position[],
  from: Position | undefined,
  to: "next" | "previous" | Position,
): Position {
  const at = from ?? START;
  if (to === "next") return ends.find((e) => before(at, e)) ?? at;
  if (to === "previous") return ends.filter((e) => before(e, at)).at(-1) ?? START;
  return ends.filter((e) => !before(to, e)).at(-1) ?? START;
}
