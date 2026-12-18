/**
 * Stepping through a Rocq document (the framework's D95), from what coq-lsp says of it: where a
 * step ends, from the sentences of `coq/getDocument`, and what is still being checked, from
 * `$/coq/fileProgress`. Pure, so that unit tests import it.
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

/** Whether `a` comes before `b`; the same position is not before itself. */
export const before = (a: Position, b: Position): boolean =>
  a.line < b.line || (a.line === b.line && a.character < b.character);

const START: Position = { line: 0, character: 0 };

/**
 * Where the checked text ends after a step: `next` is the end of the first sentence that ends
 * after `from`, `previous` the end of the last that ends before it, and a place the end of the
 * last that ends at or before it. The start of the document when no sentence qualifies; `from`
 * itself when `next` finds no sentence after it. `spans` are the sentences, in order.
 */
export function stepTarget(
  spans: readonly Range[],
  from: Position | undefined,
  to: "next" | "previous" | Position,
): Position {
  const ends = spans.filter((s) => before(s.start, s.end)).map((s) => s.end);
  const at = from ?? START;
  if (to === "next") return ends.find((e) => before(at, e)) ?? at;
  const limit = to === "previous" ? at : to;
  const fits = (e: Position) => (to === "previous" ? before(e, limit) : !before(limit, e));
  return ends.filter(fits).at(-1) ?? START;
}

/**
 * Ranges as `playground/checking` takes them: in order, those that touch or overlap joined,
 * and what is past the most one message holds joined into the last, so that nothing still checked is said to be
 * checked.
 */
export function joinRanges(ranges: readonly Range[]): Range[] {
  const sorted = [...ranges].sort((a, b) =>
    before(a.start, b.start) ? -1 : before(b.start, a.start) ? 1 : 0,
  );
  const joined: Range[] = [];
  for (const r of sorted) {
    const last = joined.at(-1);
    if (last && !before(last.end, r.start)) {
      if (before(last.end, r.end)) last.end = r.end;
    } else if (last && joined.length === MAX_CHECKING_RANGES) {
      if (before(last.end, r.end)) last.end = r.end;
    } else joined.push({ start: r.start, end: r.end });
  }
  return joined;
}
