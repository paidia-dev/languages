/**
 * The places of R's errors and warnings, as diagnostics at the lines of the document. R's own text of them is
 * in the output, as R words it, and names no lines.
 */
import type { Diagnostic } from "@paidia/worker";

/** What playground.c tells of a run. */
export interface Report {
  kind: "error" | "warning";
  /** From 1, of the whole program, the page's hidden lines too. */
  line: number;
  /** From 1; 0 for the whole line. */
  column: number;
  message: string;
}

/** Reads playground.c's lines: `error 12 5 Error in f(2) : boom\n`. */
export function parseReports(text: string): Report[] {
  return text.split("\n").flatMap((line) => {
    const match = /^(error|warning) (-?\d+) (-?\d+) (.*)$/.exec(line);
    if (match === null) return [];
    const [, kind, at, column, message] = match as unknown as string[];
    return {
      kind: kind as Report["kind"],
      line: Number(at),
      column: Number(column),
      message: (message as string)
        .replace(/\\([n\\])/g, (_, c) => (c === "n" ? "\n" : "\\"))
        // Rscript's list of the calls is in the output.
        .replace(/\nCalls: .*\s*$/s, "")
        .trimEnd(),
    };
  });
}

/**
 * Where R's first `count` columns of a line end, in the UTF-16 units of a document: R counts code points,
 * and moves a tab on to the next multiple of 8.
 */
export function after(line: string | undefined, count: number): number {
  let column = 0;
  let at = 0;
  for (const c of line ?? "") {
    if (column >= count) break;
    column = c === "\t" ? (Math.floor(column / 8) + 1) * 8 : column + 1;
    at += c.length;
  }
  return at;
}

/** The range from `column` (from 0) to the end of a line, without the space around it. */
function rest(lines: string[], line: number, column: number) {
  const text = lines[line] ?? "";
  const end = text.trimEnd().length;
  const indent = text.length - text.trimStart().length;
  const start = Math.min(Math.max(column, indent), end);
  return { start: { line, character: start }, end: { line, character: end } };
}

/**
 * A run's reports as diagnostics of the document. The reader's
 * code is from the line `first` of the program to `last`: what is in the page's hidden code is told at the
 * nearest line that the reader sees, and says so.
 */
export function diagnostics(
  reports: Report[],
  document: string,
  { first, last }: { first: number; last: number },
): Diagnostic[] {
  const lines = document.split("\n");
  const seen = new Set<string>();
  return reports.flatMap(({ kind, line, column, message }) => {
    const isHidden = line < first || line > last;
    const at = Math.min(Math.max(line, first), Math.max(first, last)) - 1;
    // Another statement before it on its line: R counted from the statement.
    const from = column === 0 || (lines[at] ?? "").includes(";") ? 0 : after(lines[at], column - 1);
    const found: Diagnostic = {
      range: isHidden
        ? { start: { line: at, character: 0 }, end: { line: at, character: 0 } }
        : rest(lines, at, from),
      severity: kind === "error" ? 1 : 2,
      source: "R",
      message: isHidden ? `In the page's hidden code: ${message}` : message,
    };
    // A warning in a loop is one.
    const key = JSON.stringify(found);
    if (seen.has(key) || seen.size >= 100) return [];
    seen.add(key);
    return [found];
  });
}

/** A function that a text calls and that R does not know; its places from 1. */
export interface Problem {
  name: string;
  line: number;
  column: number;
  end: number;
}

/**
 * What editor.R's `.check` found, as diagnostics. R's parser writes a syntax error's place into its text,
 * `<text>:2:3: unexpected symbol`, then the lines around it; or behind it, `(<text>:1:5)`.
 */
export function problems(
  { error, unknown }: { error?: string; unknown?: Problem[] },
  document: string,
): Diagnostic[] {
  const lines = document.split("\n");
  if (error !== undefined) {
    const place = /<text>:(\d+):(\d+)/.exec(error);
    const [line, column] = [Number(place?.[1] ?? 1), Number(place?.[2] ?? 0)];
    const message = error
      .replace(/^<text>:\d+:\d+:\s*/, "")
      .replace(/\s*\(<text>:\d+:\d+\)/, "")
      .replace(/\n\d+: .*$/s, "")
      .trim();
    // At the end of the text R names the line after the last.
    let at = Math.min(line, lines.length) - 1;
    while (at > 0 && (lines[at] ?? "").trim() === "") at--;
    const isEnd = message === "unexpected end of input";
    const range = rest(lines, at, 0);
    const end = isEnd ? range.end.character : after(lines[at], Math.max(column, 1));
    const start = isEnd ? Math.max(end - 1, 0) : tokenStart(lines[at] ?? "", end);
    return [
      {
        range: { start: { line: at, character: start }, end: { line: at, character: end } },
        severity: 1,
        source: "R",
        message,
      },
    ];
  }
  return (unknown ?? []).map(({ name, line, column, end }) => ({
    range: {
      start: { line: line - 1, character: after(lines[line - 1], column - 1) },
      end: { line: line - 1, character: after(lines[line - 1], end) },
    },
    severity: 2,
    source: "R",
    message: `could not find function "${name}"`,
  }));
}

/** Where the word that ends at the column `end` begins; R names the last character of what it did not expect. */
function tokenStart(line: string, end: number): number {
  return /\\?[\p{L}\p{N}._]+$|.$/su.exec(line.slice(0, end))?.index ?? 0;
}

/** Why the engine gave up without R's own words, if `error` is one of those. */
export function stopped(error: unknown): string | undefined {
  const { name, message } = error as { name?: string; message?: string };
  if (/call stack|recursion/i.test(message ?? "")) return "its functions call each other too deep";
  if (name === "RuntimeError" && /unreachable/.test(message ?? "")) return "it gave up";
  if (name === "RuntimeError" || name === "RangeError") return String(message);
  return undefined;
}
