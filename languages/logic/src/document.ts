/**
 * A cell's text: comments, the fragment pragma, and offsets.
 *
 * A line whose first character other than a space is `%` is a comment. The
 * pragma is a comment of the form `% fragment: intuitionistic first-order`: the
 * words name the fragment of the logic this cell is in, over the package's
 * default (the framework's docs/plan.md D37). deduxit reads no comments, so the text it is
 * given has every comment replaced by spaces of the same length: its
 * positions are the document's.
 */

/** A word of the pragma, with its offsets in the document. */
export interface Word {
  text: string;
  start: number;
  end: number;
}

export interface Pragma {
  /** The words after the colon. */
  words: Word[];
  /** The offset right after the colon: where a completion of the pragma starts. */
  from: number;
  /** The end of the line. */
  to: number;
}

export interface Doc {
  /** The text as written. */
  source: string;
  /** The text with every comment blanked, as deduxit reads it. */
  body: string;
  /** The first `% fragment:` line. */
  pragma: Pragma | undefined;
  /** Whether the body holds nothing but spaces. */
  empty: boolean;
}

const COMMENT = /^[ \t]*%/;
const PRAGMA = /^([ \t]*%[ \t]*fragment[ \t]*:)(.*)$/i;
const WORD = /[^\s,;]+/g;

export function parseDocument(source: string): Doc {
  let body = "";
  let pragma: Pragma | undefined;
  let offset = 0;
  for (const line of source.split(/(?<=\n)/)) {
    const content = line.replace(/\r?\n$/, "");
    if (COMMENT.test(content)) {
      body += line.replace(/[^\r\n]/g, " ");
      const match = PRAGMA.exec(content);
      if (match && !pragma) {
        const from = offset + (match[1] ?? "").length;
        const words: Word[] = [];
        for (const w of (match[2] ?? "").matchAll(WORD))
          words.push({
            text: w[0],
            start: from + w.index,
            end: from + w.index + w[0].length,
          });
        pragma = { words, from, to: offset + content.length };
      }
    } else body += line;
    offset += line.length;
  }
  return { source, body, pragma, empty: body.trim() === "" };
}

/** The offset at which each line of `text` starts. */
export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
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

export function offsetAt(text: string, starts: number[], position: Position): number {
  const line = Math.min(Math.max(position.line, 0), starts.length - 1);
  const start = starts[line] ?? 0;
  const next = starts[line + 1] ?? text.length + 1;
  return Math.min(start + Math.max(position.character, 0), next - 1, text.length);
}

export function rangeOf(text: string, start: number, end: number) {
  const starts = lineStarts(text);
  return { start: positionAt(starts, start), end: positionAt(starts, end) };
}
