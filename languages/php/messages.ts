/**
 * PHP's messages as the editor and the output need them. The interpreter
 * reports each error, warning and notice (playground.c): its level, its line
 * and, for a syntax error, the token PHP's scanner stopped at.
 */
import type { Diagnostic } from "@paidia/worker";
import type { PhpFile } from "./files.ts";

type Range = Diagnostic["range"];

export interface Report {
  /** PHP's level, such as 2 for `E_WARNING`. */
  type: number;
  /** From 1, as PHP counts. */
  line: number;
  /** The token a syntax error names, in bytes of the file. */
  token?: { start: number; length: number };
  file: string;
  message: string;
}

/** The records `pg_reports` gives: fields after 0x1F, each record ended by 0x1E. */
export function parseReports(text: string): Report[] {
  return text
    .split("\x1e")
    .slice(0, -1)
    .map((record) => {
      const [numbers = "", file = "", message = ""] = record.split("\x1f");
      const [type = 0, line = 0, start = -1, length = -1] = numbers.split(" ").map(Number);
      return { type, line, file, message, ...(start >= 0 ? { token: { start, length } } : {}) };
    });
}

/** E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR, E_USER_ERROR, E_RECOVERABLE_ERROR. */
const ERRORS = 1 | 4 | 16 | 64 | 256 | 4096;
/** E_NOTICE, E_USER_NOTICE, E_DEPRECATED, E_USER_DEPRECATED. */
const NOTICES = 8 | 1024 | 8192 | 16384;

export const isError = (report: Report): boolean => (report.type & ERRORS) !== 0;

/**
 * The line breaks PHP counts: `\n`, `\r\n` and `\r`.
 */
const LINE_BREAK = /\r\n|\r|\n/;

/** The code of a line, without the space around it. */
function lineRange(lines: string[], line: number): Range {
  const source = lines[line] ?? "";
  const end = source.trimEnd().length;
  const start = Math.min(source.length - source.trimStart().length, end);
  return { start: { line, character: start }, end: { line, character: end } };
}

/** Where a report's message is in `text`: its token, or the code of its line. */
export function rangeOf(text: string, report: Report): Range {
  const lines = text.split(LINE_BREAK);
  let line = Math.min(Math.max(report.line - 1, 0), lines.length - 1);
  if (report.token) {
    const bytes = new TextEncoder().encode(text);
    const { start, length } = report.token;
    if (start < bytes.length && length > 0) {
      const decode = (from: number, to: number) =>
        new TextDecoder().decode(bytes.subarray(from, to));
      const before = decode(0, start).split(LINE_BREAK);
      const character = (before.at(-1) ?? "").length;
      // A token can span lines (a text, HTML): its first line is enough. In a text of many
      // lines PHP can name a later one: then that line is the place.
      const [token = ""] = decode(start, start + length).split(LINE_BREAK);
      if (before.length - 1 === line && token !== "")
        return { start: { line, character }, end: { line, character: character + token.length } };
    } else {
      // The end of the text: the last line that has code.
      while (line > 0 && (lines[line] ?? "").trim() === "") line--;
    }
  }
  return lineRange(lines, line);
}

/** The message of an uncaught exception without its place and stack, which the output shows. */
export function headline(message: string): string {
  const [first = ""] = message.split("\nStack trace:\n", 1);
  if (!/^Uncaught /.test(first)) return message;
  // A TypeError's message ends in "called in <file> on line 5 and defined", then its place.
  return first.replace(/( and defined)? in \/\S+:\d+$/, "");
}

/**
 * A message of the compiler without the lines it names, which count from the start of PHP's file:
 * the editor may show others, as the page can have hidden lines.
 */
export const placeless = (message: string): string =>
  message.replace(/ \(previously declared in .*:\d+\)$| (?:on|starting) line \d+/, "");

/** The reports about `file`, known to PHP as `path`, as diagnostics of the document. */
export function diagnostics(file: PhpFile, path: string, reports: Report[]): Diagnostic[] {
  return reports
    .filter((r) => r.file === path)
    .map((r): Diagnostic => {
      const { start, end } = rangeOf(file.text, r);
      return {
        range: {
          start: { ...start, line: start.line + file.line },
          end: { ...end, line: end.line + file.line },
        },
        severity: isError(r) ? 1 : r.type & NOTICES ? 3 : 2,
        source: "php",
        message: headline(r.message),
      };
    })
    .filter((d) => d.range.start.line >= 0);
}

/**
 * Why PHP ended without a word of its own, if `error` tells. Its C code calls itself for each
 * level of nested data and of callbacks, on the browser's stack, whose end each browser words
 * its own way; Firefox's error has a type of its own.
 */
export function stopped(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  if (error instanceof RangeError || error.name === "InternalError")
    return "objects, arrays or callbacks are nested too deep for the browser's stack";
  if (error instanceof WebAssembly.RuntimeError) return error.message;
  return undefined;
}
