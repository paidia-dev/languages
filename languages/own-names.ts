/**
 * What the editors that read a text without a compiler say of a name that the text itself defines:
 * where that is, and the comment above it.
 */
import type { Diagnostic, TextDocument } from "@paidia/worker";

/** Where the name is on `line` of the document, from 0; the start of the line if it is not there. */
export function placeOf(
  { uri, text }: Pick<TextDocument, "uri" | "text">,
  line: number,
  name: string,
): { uri: string; range: Diagnostic["range"] } {
  const found = text.split(/\r\n?|\n/)[line] ?? "";
  let at = found.indexOf(name);
  // The name alone, not a part of a longer one.
  while (at >= 0 && (isLetter(found[at - 1]) || isLetter(found[at + name.length])))
    at = found.indexOf(name, at + 1);
  const start = { line, character: Math.max(at, 0) };
  const end = { line, character: at < 0 ? 0 : at + name.length };
  return { uri, range: { start, end } };
}

const isLetter = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}_]/u.test(c);

/** How a language writes its comments. */
export interface Comments {
  /** What a line that is a comment starts with, its indentation aside. */
  line: RegExp;
  /** What opens and what closes one of several lines. */
  block?: readonly [open: string, close: string];
}

/** The comment that ends on the line before `line`, as Markdown that keeps its lines; "" if there is none. */
export function commentAbove(text: string, line: number, { line: mark, block }: Comments): string {
  const rows = text.split(/\r\n?|\n/).map((row) => row.trim());
  const said: string[] = [];
  let at = line - 1;
  while (at >= 0 && mark.test(rows[at] ?? "")) said.unshift((rows[at--] ?? "").replace(mark, ""));
  if (said.length === 0 && block && rows[at]?.endsWith(block[1])) {
    const from = rows.findLastIndex((row, i) => i <= at && row.startsWith(block[0]));
    const whole = from < 0 ? "" : rows.slice(from, at + 1).join("\n");
    // What closes it must close this one.
    if (whole.indexOf(block[1]) === whole.length - block[1].length)
      for (const row of whole.slice(block[0].length, -block[1].length).split("\n"))
        said.push(row.replace(/^\*+/, ""));
  }
  return said
    .map((row) => row.trim())
    .join("\n")
    .trim()
    .replaceAll("\n", "  \n");
}
