/**
 * Positions. `runner.pl` locates text by character offsets (code points) into
 * the file with `\n` line ends (swipl.ts); the protocol counts lines and UTF-16
 * code units, which differ from code points only past the Basic Multilingual
 * Plane.
 */

export interface Position {
  line: number;
  character: number;
}

export interface Range {
  start: Position;
  end: Position;
}

export function splitLines(text: string): string[] {
  return text.split(/\r\n|\r|\n/);
}

/** The text between two positions, lines joined by `\n`. */
export function between(lines: string[], { start, end }: Range): string {
  if (start.line === end.line)
    return (lines[start.line] ?? "").slice(start.character, end.character);
  return [
    (lines[start.line] ?? "").slice(start.character),
    ...lines.slice(start.line + 1, end.line),
    (lines[end.line] ?? "").slice(0, end.character),
  ].join("\n");
}

/** The position of a character offset (in code points) into the text, lines joined by `\n`. */
export function fromOffset(lines: string[], offset: number): Position {
  let rest = offset;
  for (let line = 0; line < lines.length; line++) {
    const text = lines[line] ?? "";
    let units = 0;
    let points = 0;
    for (const point of text) {
      if (points === rest) break;
      units += point.length;
      points += 1;
    }
    if (rest <= points) return { line, character: units };
    rest -= points + 1;
  }
  const last = Math.max(0, lines.length - 1);
  return { line: last, character: (lines[last] ?? "").length };
}
