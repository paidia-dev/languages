/**
 * jq's messages about a filter, with their places in it. jq writes them as
 *
 *   jq: error: syntax error, unexpected end of file at <top-level>, line 1, column 6:
 *       .foo |
 *            ^
 *
 * with the column and the marks in bytes, and one that has no place without
 * the lines after the first.
 */
import type { Range } from "@paidia/protocol";

export interface Message {
  message: string;
  range: Range;
}

const PLACED =
  /jq: error: ((?:(?!jq: error: )[\s\S])*?) at <top-level>, line (\d+), column (\d+)(:\n {4}[^\n]*\n *)(\^+)/g;
const UNPLACED = /^jq: error: ([^\n]*)$/;

/**
 * How a filter goes to jq as an argument: one that starts with `-`, such as
 * `-1`, would be an option, so a space goes before it (`shift` 1).
 */
export function asArgument(filter: string): { argument: string; shift: number } {
  return filter.startsWith("-")
    ? { argument: ` ${filter}`, shift: 1 }
    : { argument: filter, shift: 0 };
}

/** The UTF-16 index of byte `offset` of `line`. */
function character(line: string, offset: number): number {
  const bytes = new TextEncoder().encode(line).subarray(0, Math.max(0, offset));
  return new TextDecoder().decode(bytes).length;
}

/** The messages in jq's text, for a filter that went in as `asArgument` says. */
export function readMessages(text: string, filter: string): Message[] {
  const { shift } = asArgument(filter);
  const lines = filter.split("\n");
  const messages: Message[] = [];
  for (const found of text.matchAll(PLACED)) {
    const line = Number(found[2]) - 1;
    const column = Number(found[3]) - 1 - (line === 0 ? shift : 0);
    const source = lines[line] ?? "";
    messages.push({
      message: (found[1] ?? "").trim(),
      range: {
        start: { line, character: character(source, column) },
        end: { line, character: character(source, column + (found[5]?.length ?? 1)) },
      },
    });
  }
  for (const line of text.replace(PLACED, "").split("\n")) {
    const message = UNPLACED.exec(line)?.[1];
    if (message)
      messages.push({
        message,
        range: {
          start: { line: 0, character: 0 },
          end: { line: 0, character: lines[0]?.length ?? 0 },
        },
      });
  }
  return messages;
}

/**
 * jq's text with its line numbers as the reader counts them: the first
 * `firstLine` lines are hidden from them, and a place there reads `<setup>`
 * where jq says `<top-level>`.
 */
export function countLines(text: string, firstLine: number): string {
  if (firstLine === 0) return text;
  return text.replace(PLACED, (_, message, line, column, source, marks) => {
    const own = Number(line) - firstLine;
    const at = own > 0 ? `<top-level>, line ${own}` : `<setup>, line ${line}`;
    return `jq: error: ${message} at ${at}, column ${column}${source}${marks}`;
  });
}
