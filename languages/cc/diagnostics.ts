/**
 * What clang says, read from its text. `-fdiagnostics-print-source-range-info` puts the ranges a
 * diagnostic is about after its place, and `-fdiagnostics-parseable-fixits` each edit clang
 * proposes on a line of its own (both count the lines of the whole text, whatever `#line` says):
 *
 *   main.c:3:9:{3:5-3:8}{3:11-3:12}: warning: … [-Wformat]
 *   fix-it:"main.c":{3:9-3:9}:"&"
 *
 * A run shows the same text without these.
 */
import type { Position, Range } from "@paidia/protocol";
import type { Diagnostic } from "@paidia/worker";
import type { Source } from "./source.ts";

/** clang's options for the text `parse` reads. */
export const READABLE = ["-fdiagnostics-print-source-range-info", "-fdiagnostics-parseable-fixits"];

export interface Fix {
  title: string;
  edits: { range: Range; newText: string }[];
}
export interface Found extends Diagnostic {
  range: Range;
  fixes: Fix[];
}

interface Said {
  severity: "error" | "warning" | "remark" | "note";
  message: string;
  file: string;
  line: number;
  column: number;
  ranges: [number, number, number, number][];
  edits: { file: string; range: [number, number, number, number]; text: string }[];
  /** The line of the reader's `#include` through which clang came to the file. */
  included?: { file: string; line: number };
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: an escape sequence starts with one.
const STYLE = /\x1b\[[\d;]*[mK]/g;
/**
 * A line of the text clang shows, which `READABLE` moves by a space; the colours of the code stay
 * where they were, a character early.
 */
// biome-ignore lint/suspicious/noControlCharactersInRegex: as above.
const SNIPPET = /^((?:\x1b\[[\d;]*m)*\s*(\d*) \| )(.*)/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: as above.
const EARLY = /((?:\x1b\[[\d;]*m)+)(.)/gu;
const PLACE =
  /^(.+?):(\d+):(\d+):((?:\{\d+:\d+-\d+:\d+\})*)(?:: | )(?:fatal )?(error|warning|remark|note): (.*)$/;
const FIX = /^fix-it:"((?:[^"\\]|\\.)*)":\{(\d+):(\d+)-(\d+):(\d+)\}:"((?:[^"\\]|\\.)*)"$/;
const INCLUDED = /^(?:In file included|\s+) from (.+?):(\d+)[:,]/;
const COUNT = /^\d+ (?:warnings?|errors?)\b.* generated\.$/;
const RANGE = /\{(\d+):(\d+)-(\d+):(\d+)\}/g;

const unquote = (text: string) =>
  text.replace(/\\(?:([0-7]{3})|(.))/g, (_, octal: string | undefined, c: string) =>
    octal
      ? String.fromCharCode(Number.parseInt(octal, 8))
      : c === "n"
        ? "\n"
        : c === "t"
          ? "\t"
          : c,
  );
const four = (m: RegExpMatchArray, from: number) =>
  [0, 1, 2, 3].map((i) => Number(m[from + i])) as [number, number, number, number];

function read(output: string): Said[] {
  const all: Said[] = [];
  let included: Said["included"];
  /** clang gives the way to a file once, before the first diagnostic there. */
  const ways = new Map<string, NonNullable<Said["included"]>>();
  for (const line of output.replace(STYLE, "").split("\n")) {
    const place = PLACE.exec(line);
    const fix = FIX.exec(line);
    const from = INCLUDED.exec(line);
    if (from) included ??= { file: from[1] as string, line: Number(from[2]) };
    else if (fix)
      all.at(-1)?.edits.push({
        file: unquote(fix[1] as string),
        range: four(fix, 2),
        text: unquote(fix[6] as string),
      });
    else if (place) {
      const [, file, row, column, ranges, severity, message] = place as unknown as string[];
      if (included) ways.set(file as string, included);
      included = undefined;
      const way = ways.get(file as string);
      all.push({
        severity: severity as Said["severity"],
        message: message as string,
        file: file as string,
        line: Number(row),
        column: Number(column),
        ranges: [...(ranges as string).matchAll(RANGE)].map((m) => four(m, 1)),
        edits: [],
        ...(way ? { included: way } : {}),
      });
    }
  }
  return all;
}

const LINE_BREAK = /\r\n|\r|\n/;
const TOP: Position = { line: 0, character: 0 };
const SEVERITY = { error: 1, warning: 2, remark: 3 } as const;
/** The document's range a diagnostic is about: the part of it that holds its place, or a token. */
function rangeOf(source: Source, said: Said): Range | undefined {
  const at = source.position(said.file, said.line, said.column);
  if (!at) return undefined;
  for (const [line, column, endLine, endColumn] of said.ranges) {
    const start = source.inText(said.file, line, column);
    const end = source.inText(said.file, endLine, endColumn);
    if (!start || !end || start.line !== at.line || end.line !== at.line) continue;
    if (start.character <= at.character && at.character < end.character) return { start, end };
  }
  return source.token(at);
}

/** A line of clang's text without what `READABLE` does to it. */
const plain = (line: string) =>
  line.replace(SNIPPET, (_, head: string, number: string, code: string) => {
    const colored = number === "" ? code : code.replace(EARLY, "$2$1");
    return head + colored.replace(" ", "");
  });

/**
 * What ended clang itself on `text`, as a diagnostic. It does not say where it was, so this stands at
 * the first line that is not as in `before`, the last text it could read; else at the last line
 * with code, which is the reader's and not one of the hidden lines.
 */
export function stopped(
  message: string,
  text: string,
  before?: string,
): Diagnostic & { range: Range } {
  const lines = text.split(LINE_BREAK);
  const old = before?.split(LINE_BREAK);
  let line = old ? lines.findIndex((l, i) => l !== old[i]) : -1;
  if (line < 0)
    line = Math.max(
      0,
      lines.findLastIndex((l) => l.trim() !== ""),
    );
  const { length } = lines[line] as string;
  const start = { line, character: 0 };
  return {
    range: { start, end: { line, character: length } },
    severity: 1,
    source: "clang",
    message,
  };
}

/** The most notes a diagnostic shows in the editor. clang gives all of them to a run. */
export const NOTES = 6;

/**
 * A note as a line of the message it belongs to, with the line of code it is about if that is
 * another one. By its text and not by its number: the editor may count from after hidden lines,
 * of which a language server is not told.
 */
export function noted(message: string, code = ""): string {
  const shown = code.trim();
  if (shown === "") return `\n${message}`;
  return `\n${message}: ${shown.length > 80 ? `${shown.slice(0, 80)}…` : shown}`;
}

/** What is wrong at a line of a file beside the code, for a mark at the `#include` that leads there. */
export const inHeader = (file: string, line: number, message: string): string =>
  `${file}:${line}: ${message}`;

/** clang's diagnostics as the editor's: each error or warning, with its notes in its message. */
export function parse(output: string, source: Source): Found[] {
  const found: Found[] = [];
  /** The last one, while its place is a header's: a note may bring it to the reader's code. */
  let elsewhere: Found | undefined;
  let notes = 0;
  for (const said of read(output)) {
    const range = rangeOf(source, said);
    if (said.severity === "note") {
      const of = found.at(-1);
      if (!of) continue;
      const fix = fixOf(source, said);
      if (fix) of.fixes.push(fix);
      if (range && of === elsewhere) {
        of.range = range;
        elsewhere = undefined;
      }
      // How the library's templates came to use one another says nothing about the reader's code.
      const inside = !range && said.message.startsWith("in instantiation of");
      const other = range && range.start.line !== of.range.start.line;
      const line = noted(said.message, other ? source.line(range.start.line) : "");
      if (!inside && !of.message.includes(line) && ++notes <= NOTES) of.message += line;
      continue;
    }
    const [, message = "", code] = /^(.*?)(?: \[(-W[^\],]+)[^\]]*\])?$/.exec(said.message) ?? [];
    const fix = fixOf(source, { ...said, message });
    const one: Found = {
      range: range ?? includeOf(source, said) ?? { start: TOP, end: TOP },
      severity: SEVERITY[said.severity],
      source: "clang",
      // The library's own files have a path from the root.
      message:
        range || !said.included || said.file.startsWith("/")
          ? message
          : inHeader(said.file, said.line, message),
      ...(code === undefined ? {} : { code }),
      fixes: fix ? [fix] : [],
    };
    found.push(one);
    elsewhere = range ? undefined : one;
    notes = 0;
  }
  // A template's error comes again for each function of the library that meets it.
  const seen = new Set<string>();
  return found.filter(({ range, message }) => {
    const key = `${range.start.line}:${range.start.character}:${message.split("\n")[0]}`;
    return !seen.has(key) && seen.add(key);
  });
}

/** The reader's `#include` through which clang came to a diagnostic's file. */
function includeOf(source: Source, { included }: Said): Range | undefined {
  const start = included && source.position(included.file, included.line, 1);
  return start && { start, end: { ...start, character: source.line(start.line).length } };
}

/** The edits clang proposes with a diagnostic, as one fix; undefined if one is not in the code. */
function fixOf(source: Source, said: Said): Fix | undefined {
  const edits = said.edits.flatMap(({ file, range: [line, column, endLine, endColumn], text }) => {
    const start = source.inText(file, line, column);
    const end = source.inText(file, endLine, endColumn);
    return start && end ? [{ range: { start, end }, newText: text }] : [];
  });
  if (edits.length === 0 || edits.length < said.edits.length) return undefined;
  return { title: titleOf(source, said, edits), edits };
}

function titleOf(source: Source, { severity, message }: Said, edits: Fix["edits"]): string {
  // A note with edits says what they do: "place parentheses around the assignment to …".
  const [edit] = edits;
  if (severity === "note" || edits.length > 1 || !edit) return message;
  const { start, end } = edit.range;
  const old = source.line(start.line).slice(start.character, end.character);
  if (old === "") return `insert '${edit.newText.trim()}'`;
  return edit.newText === "" ? `remove '${old}'` : `change '${old}' to '${edit.newText}'`;
}

/**
 * clang's text as it is without the options of `READABLE`, one piece for each error or warning
 * with its notes, and the place in the document it is about.
 */
export function pieces(output: string, source: Source): { text: string; range?: Range }[] {
  const all: { text: string; range?: Range }[] = [];
  let next = true;
  for (const [line] of output.matchAll(/.*\n|.+$/g)) {
    const bare = line.replace(STYLE, "").trimEnd();
    if (FIX.test(bare)) continue;
    const [said] = PLACE.test(bare) ? read(bare) : [];
    const from = INCLUDED.test(bare);
    // The way to a file opens the piece of the diagnostic after it.
    if (
      all.length === 0 ||
      (next && (from || (said && said.severity !== "note"))) ||
      COUNT.test(bare)
    )
      all.push({ text: "" });
    const piece = all.at(-1) as (typeof all)[number];
    next = !from;
    piece.text += said ? line.replace(/:(?:\{\d+:\d+-\d+:\d+\})+:/, ":") : plain(line);
    const range = said && rangeOf(source, said);
    if (range) piece.range ??= range;
  }
  return all;
}
