/** A picture in words, for whoever does not see it: the `text` of an item that is an image is read out as a whole. */
import { count } from "./show.ts";

/** As many lines of a large picture. */
const MAX_LINES = 200;

/** The title as a sentence, then a line for each part of the picture. */
export function described(title: string, parts: readonly string[]): string {
  const rest = parts.length - MAX_LINES;
  const more = rest > 0 ? [`and ${count(rest, "line")} more`] : [];
  return [`${title}.`, ...parts.slice(0, MAX_LINES), ...more].join("\n");
}
