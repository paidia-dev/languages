/**
 * Offsets in a text and LSP positions (a line and a UTF-16 column), which
 * JavaScript's string offsets are too. Shared by both workers. A copy of
 * languages/typescript/positions.ts (a package's workers are bundled alone).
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
