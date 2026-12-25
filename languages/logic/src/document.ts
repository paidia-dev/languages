/**
 * A cell's text: comments, the fragment pragma, and offsets.
 *
 * A comment goes from `%` to the end of the line. The
 * pragma is a comment on a line of its own, of the form `% fragment: intuitionistic first-order`: the
 * words name the fragment of the logic this cell is in, over the package's
 * default (the framework's docs/plan.md D37). deduxit reads no comments, so the text it is
 * given has every comment replaced by spaces of the same length: its
 * positions are the document's.
 */
import { positionAt } from "@paidia/protocol";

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

const COMMENT = /%[^\r\n]*/;
const PRAGMA = /^([ \t]*%[ \t]*fragment[ \t]*:)(.*)$/i;
const WORD = /[^\s,;]+/g;

export function parseDocument(source: string): Doc {
  let body = "";
  let pragma: Pragma | undefined;
  let offset = 0;
  for (const line of source.split(/(?<=\n)/)) {
    const content = line.replace(/\r?\n$/, "");
    body += line.replace(COMMENT, (comment) => " ".repeat(comment.length));
    const match = pragma ? null : PRAGMA.exec(content);
    if (match) {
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
    offset += line.length;
  }
  return { source, body, pragma, empty: body.trim() === "" };
}

export function rangeOf(text: string, start: number, end: number) {
  return { start: positionAt(text, start), end: positionAt(text, end) };
}
