/**
 * The PHP files a playground's document holds. The host puts a page's hidden setup and prelude
 * before the reader's code, each ended by the line `?>` (`document.terminator`). PHP gets them
 * as a file of their own, so that it counts the reader's lines from 1, and the reader's file may
 * begin with `declare(strict_types=1)` or `namespace`, as PHP asks.
 */

export interface PhpFile {
  text: string;
  /** The document's line, from 0, that is the file's first; less than 0 if lines come before it. */
  line: number;
}

/** The files of a run: what is hidden, if anything is, then the reader's code. */
export function runFiles(
  text: string,
  firstLine: number,
  context: { text: string }[],
): { hidden?: PhpFile; code: PhpFile } {
  let at = 0;
  for (let line = 0; line < firstLine && at < text.length; line++) {
    const next = text.indexOf("\n", at);
    at = next < 0 ? text.length : next + 1;
  }
  const code = { text: text.slice(at), line: firstLine };
  const before = context.map((c) => `${c.text.replace(/\n$/, "")}\n?>\n`).join("");
  // The last `?>` is only the document's: a part that has its own would print it.
  const hidden = (before + text.slice(0, at)).replace(/\n\?>\n$/, "\n");
  if (hidden === "") return { code };
  return { hidden: { text: hidden, line: 1 - before.split("\n").length }, code };
}

/**
 * The files a document looks like, for the language server, which is not told where the reader's
 * code begins: a new one after each line `?>` that `<?php` follows at once.
 */
export function likelyFiles(text: string): PhpFile[] {
  const files: PhpFile[] = [];
  let line = 0;
  for (const part of text.split(/(?<=^\?>\n)(?=<\?php\b)/m)) {
    files.push({ text: part, line });
    line += part.split("\n").length - 1;
  }
  return files;
}
