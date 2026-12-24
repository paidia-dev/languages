/** Places through a source map, for the JavaScript and TypeScript packages. */
import type { Position } from "@paidia/protocol";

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
