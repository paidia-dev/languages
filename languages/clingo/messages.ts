/**
 * clingo's messages and their places. clingo writes
 *
 *   program.lp:2:5-9: info: atom does not occur in any rule head:
 *     q(X)
 *
 * with lines and columns from 1, columns in bytes, and `2:5-3:4` for a place that ends on another
 * line. A `note` after an error belongs to it.
 */
import type { Range } from "@paidia/protocol";

/** The name the document has in clingo's messages. */
export const PROGRAM = "program.lp";

export interface Message {
  severity: "error" | "warning" | "info";
  text: string;
  range: Range;
}

const PLACE = String.raw`program\.lp:(\d+):(\d+)-(?:(\d+):)?(\d+)`;
const HEAD = new RegExp(`^${PLACE}: (error|warning|info|note): (.*)$`);

/** The UTF-16 index of byte `offset` of `line`. */
function character(line: string, offset: number): number {
  const bytes = new TextEncoder().encode(line).subarray(0, Math.max(0, offset));
  return new TextDecoder().decode(bytes).length;
}

/** The messages in clingo's text about `source`; those of other files have no place here. */
export function readMessages(text: string, source: string): Message[] {
  const lines = source.split("\n");
  const messages: Message[] = [];
  /** Whether the last message has a note. */
  let noted = false;
  for (const line of text.split("\n")) {
    const found = HEAD.exec(line);
    if (found) {
      const [, startLine, startColumn, endLine, endColumn, severity, words = ""] = found;
      const at = (row: string | undefined, column: string | undefined) => {
        // A place past the end of the text is its end.
        const index = Math.min(Number(row) - 1, lines.length - 1);
        return { line: index, character: character(lines[index] ?? "", Number(column) - 1) };
      };
      const range = { start: at(startLine, startColumn), end: at(endLine ?? startLine, endColumn) };
      const last = messages.at(-1);
      if (severity === "note" && last) {
        last.text += `\n${words}`;
        // "'X' is unsafe" is at the variable, which says more than the whole rule.
        if (!noted) last.range = range;
        noted = true;
      } else {
        messages.push({
          severity: severity === "error" || severity === "warning" ? severity : "info",
          text: words,
          range,
        });
        noted = false;
      }
    } else if (line.startsWith("  ") && messages.length > 0) {
      const last = messages[messages.length - 1] as Message;
      last.text += `\n${line}`;
    }
  }
  return messages;
}

/**
 * clingo's text with its line numbers as the reader counts them, from the first line of their code:
 * the first `firstLine` lines of the document are hidden from them, and a place there says so. A
 * place that begins there and ends in the reader's code has the word `line` before its end.
 */
export function countLines(text: string, firstLine: number): string {
  if (firstLine === 0) return text;
  return text.replace(
    new RegExp(PLACE, "g"),
    (_, line: string, column: string, endLine: string | undefined, endColumn: string) => {
      const hidden = (n: string) => Number(n) <= firstLine;
      const own = (n: string) => (hidden(n) ? n : String(Number(n) - firstLine));
      const start = `${hidden(line) ? "hidden line " : ""}${own(line)}`;
      const end = endLine
        ? `${hidden(line) && !hidden(endLine) ? "line " : ""}${own(endLine)}:`
        : "";
      return `${PROGRAM}:${start}:${column}-${end}${endColumn}`;
    },
  );
}
