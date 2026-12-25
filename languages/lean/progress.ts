/**
 * What Lean still checks in a document, from `$/lean/fileProgress`, as `playground/checking`
 * takes it (the framework's D95). Pure, so that unit tests import it.
 */
import { MAX_CHECKING_RANGES } from "@paidia/protocol";

export interface Position {
  line: number;
  character: number;
}

export interface Range {
  start: Position;
  end: Position;
}

/** One entry of `$/lean/fileProgress`'s `processing`: kind 1 is being checked, 2 a fatal error. */
export interface Processing {
  range: Range;
  kind?: number;
}

/** Whether `a` comes before `b`; the same position is not before itself. */
export const before = (a: Position, b: Position): boolean =>
  a.line < b.line || (a.line === b.line && a.character < b.character);

/** The ranges Lean is still checking: those of kind 1 (or none named); a fatal error's are not. */
export function stillChecking(processing: readonly Processing[]): Range[] {
  return processing.filter((p) => (p.kind ?? 1) === 1).map((p) => p.range);
}

/**
 * Ranges as `playground/checking` takes them: in order, those that touch or overlap joined,
 * and what is past the most one message holds joined into the last, so that nothing still
 * checked is said to be checked.
 */
export function joinRanges(ranges: readonly Range[]): Range[] {
  const sorted = [...ranges].sort((a, b) =>
    before(a.start, b.start) ? -1 : before(b.start, a.start) ? 1 : 0,
  );
  const joined: Range[] = [];
  for (const r of sorted) {
    const last = joined.at(-1);
    if (last && (!before(last.end, r.start) || joined.length === MAX_CHECKING_RANGES)) {
      if (before(last.end, r.end)) last.end = { ...r.end };
    } else joined.push({ start: { ...r.start }, end: { ...r.end } });
  }
  return joined;
}

/** Whether two lists of ranges say the same: Lean repeats a progress report unchanged. */
export function sameRanges(a: readonly Range[], b: readonly Range[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
