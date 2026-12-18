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
