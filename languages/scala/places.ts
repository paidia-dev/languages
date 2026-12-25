/**
 * Where in the program an exception began: the places of a JavaScript stack, by the source map that
 * the Scala.js linker gives with the program's module (tc39.es/ecma426), in the reader's file.
 */

const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** The numbers of a segment, in base 64 VLQ. */
function numbers(segment: string): number[] {
  const all: number[] = [];
  let value = 0;
  let shift = 0;
  for (const digit of segment) {
    const bits = DIGITS.indexOf(digit);
    value += (bits & 31) * 2 ** shift;
    shift += 5;
    if (bits & 32) continue;
    all.push(value % 2 === 0 ? value / 2 : -(value - 1) / 2);
    value = 0;
    shift = 0;
  }
  return all;
}

/** The line and the column of each frame of `stack` in the module at `url`, from 0, the innermost first. */
export function frames(stack: string, url: string): [line: number, column: number][] {
  return stack.split("\n").flatMap((frame): [number, number][] => {
    if (!frame.includes(url)) return [];
    const at = /:(\d+):(\d+)\)?$/.exec(frame);
    return at ? [[Number(at[1]) - 1, Number(at[2]) - 1]] : [];
  });
}

/** The line of `file` (from 0) that the innermost of `places` in it stands for. */
export function lineIn(
  file: string,
  places: readonly [line: number, column: number][],
  sourceMap: string,
): number | undefined {
  const { sources, mappings } = JSON.parse(sourceMap) as { sources: string[]; mappings: string };
  const wanted = new Set(places.map(([line]) => line));
  /** For each line asked for: where its segments begin, and what they stand for. */
  const lines = new Map<number, { column: number; source: number; line: number }[]>();
  let source = 0;
  let line = 0;
  for (const [index, text] of mappings.split(";").entries()) {
    let column = 0;
    const segments: { column: number; source: number; line: number }[] = [];
    for (const segment of text === "" ? [] : text.split(",")) {
      const [toColumn = 0, bySource, byLine = 0] = numbers(segment);
      column += toColumn;
      source += bySource ?? 0;
      line += byLine;
      segments.push({ column, source: bySource === undefined ? -1 : source, line });
    }
    if (wanted.has(index)) lines.set(index, segments);
  }
  for (const [at, column] of places) {
    const found = lines.get(at)?.findLast((segment) => segment.column <= column);
    if (found && sources[found.source]?.endsWith(`/${file}`)) return found.line;
  }
  return undefined;
}
