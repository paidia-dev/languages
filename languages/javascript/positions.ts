/**
 * Offsets in a text and LSP positions (a line and a UTF-16 column), which
 * TypeScript's offsets are too. Shared by the workers of the JavaScript and
 * TypeScript packages.
 */

/** The offset at which each line of `text` starts. */
export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 13 && text.charCodeAt(i + 1) === 10) i++;
    if (c === 10 || c === 13) starts.push(i + 1);
  }
  return starts;
}

export interface Position {
  line: number;
  character: number;
}

export function positionAt(starts: number[], offset: number): Position {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if ((starts[mid] ?? 0) <= offset) low = mid;
    else high = mid - 1;
  }
  return { line: low, character: offset - (starts[low] ?? 0) };
}

/** The offset of a position; a line past the end is the last line, a column past its end is its end. */
export function offsetAt(text: string, starts: number[], position: Position): number {
  const line = Math.min(Math.max(position.line, 0), starts.length - 1);
  const start = starts[line] ?? 0;
  const next = starts[line + 1] ?? text.length + 1;
  return Math.min(start + Math.max(position.character, 0), next - 1, text.length);
}

/** Ranges of a text `skip` lines into another, as ranges of the latter: what context put before a document. */
export function shifted<T extends { range: { start: Position; end: Position } }>(
  items: T[],
  skip: number,
): T[] {
  return items.map((d) => ({
    ...d,
    range: {
      start: { ...d.range.start, line: Math.max(0, d.range.start.line - skip) },
      end: { ...d.range.end, line: Math.max(0, d.range.end.line - skip) },
    },
  }));
}

const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** The numbers of a source map's segment, in base64 with five bits a digit and the sign last. */
function numbers(segment: string): number[] {
  const found: number[] = [];
  let value = 0;
  let shift = 0;
  for (const digit of segment) {
    const bits = DIGITS.indexOf(digit);
    value += (bits & 31) << shift;
    shift += 5;
    if (bits & 32) continue;
    found.push(value & 1 ? -(value >> 1) : value >> 1);
    value = shift = 0;
  }
  return found;
}

/**
 * The position in the source of `at` in the text that was made of it, by the source map `map` (its
 * JSON, of one source): of the last segment that begins at or before `at` on its line, or of the
 * line's first.
 */
export function positionIn(map: string | undefined, at: Position): Position | undefined {
  if (map === undefined) return undefined;
  const { mappings } = JSON.parse(map) as { mappings: string };
  let line = 0;
  let character = 0;
  let found: Position | undefined;
  for (const [index, segments] of mappings.split(";").entries()) {
    if (index > at.line) break;
    let column = 0;
    for (const segment of segments === "" ? [] : segments.split(",")) {
      const [columns = 0, , lines = 0, characters = 0] = numbers(segment);
      column += columns;
      line += lines;
      character += characters;
      if (index === at.line && (found === undefined || column <= at.character))
        found = { line, character };
    }
  }
  return found;
}
