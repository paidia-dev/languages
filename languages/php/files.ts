/**
 * The PHP files a playground's document holds. The host puts a page's hidden setup and prelude
 * before the reader's code, each ended by the line `?>` (`document.terminator`). PHP gets them
 * as a file of their own, so that it counts the reader's lines from 1, and the reader's file may
 * begin with `declare(strict_types=1)` or `namespace`, as PHP asks.
 */
import type { Report } from "./messages.ts";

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
  // After a part that ends in a `?>` of its own PHP would print the document's: one that opens
  // and closes prints nothing and keeps the lines. The last is not needed at all.
  const hidden = (before + text.slice(0, at))
    .replace(/(?<=\?>\n)\?>(?=\n)/g, "<?php ?>")
    .replace(/\n(\?>|<\?php \?>)\n$/, "\n");
  if (hidden === "") return { code };
  return { hidden: { text: hidden, line: 1 - before.split("\n").length }, code };
}

/** The numbers PHP gives its two kinds of error in a text it cannot compile. */
const PARSE_ERROR = 4;
const COMPILE_ERROR = 64;

/**
 * Checks a document for the language server, which is not told where the reader's code begins, with
 * PHP's own `lint` of one file. Hidden code before the reader's makes no syntax error, but a
 * compile error where the reader's begins with `declare` or `namespace`: then each file the
 * document looks like is checked alone, and if one of them does not parse, the document was not
 * those files and nothing is told.
 */
export function check(
  text: string,
  lint: (text: string) => Report[],
): { file: PhpFile; reports: Report[] }[] {
  const has = (reports: Report[], type: number) => reports.some((r) => r.type === type);
  const reports = lint(text);
  const files = likelyFiles(text);
  if (files.length === 1 || !has(reports, COMPILE_ERROR))
    return [{ file: { text, line: 0 }, reports }];
  const parts = files.map((file) => ({ file, reports: lint(file.text) }));
  return parts.some((part) => has(part.reports, PARSE_ERROR)) ? [] : parts;
}

/**
 * The files a document looks like: a new one after each line `?>` that `<?php` follows at once, or
 * after a first line `#!…`, which PHP skips.
 */
export function likelyFiles(text: string): PhpFile[] {
  const files: PhpFile[] = [];
  let line = 0;
  for (const part of text.split(/(?<=^\?>\n)(?=(?:#!.*\n)?<\?php\b)/im)) {
    files.push({ text: part, line });
    line += part.split("\n").length - 1;
  }
  return files;
}
