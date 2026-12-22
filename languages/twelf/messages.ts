/**
 * What Twelf says, sorted: errors with places in the document, the answers of queries, and what it
 * proved about the signature. Twelf hands its messages over one by one, so each kind is known by how
 * its first message begins.
 */
import type { Diagnostic, Position } from "@paidia/worker";

/** What a message belongs to. */
export type Part = "signature" | "answers" | "theorems" | "error";

/** A place as Twelf writes it: `string:3.7-3.11`, lines and columns from 1, columns in bytes. */
const PLACE = /string:(\d+)\.(\d+)-(\d+)\.(\d+)/;
const PLACED = new RegExp(`^${PLACE.source} Error: \\n`);
/** An error begins with the text's name, but for these few, which are about Twelf itself. */
const ERROR = /^(?:string:|Signature error: |Constraint Solver Manager error: |Double-checking )/;
/** What Twelf refuses unless its flag `unsafe` is on. */
const UNSAFE = /(%\w+) not safe: Toggle `unsafe' flag/;

const ANSWER = /^%(?:query|fquery|querytabled|solve|define)\b/;
const THEOREM =
  /^%(?:mode|unique|worlds|covers|total|terminates|reduces|theorem|prove|establish|assert|QED)\b/;

/** Whether a message is an error; the prover also prints marks of its progress. */
export const isError = (message: string) => ERROR.test(message);

/** Sorts the messages of one check, in their order. `solved` holds the names `%solve` defines. */
export function sorter(solved: ReadonlySet<string>) {
  // The messages of a query run from `%query` to a line of underscores; those of a `%solve` from
  // there to the last constant it defines.
  let query = false;
  let solve = false;
  return (message: string): Part => {
    if (isError(message)) return "error";
    if (query) {
      if (message.startsWith("____")) query = false;
      return "answers";
    }
    if (solve) {
      const name = /^([^\s:=]+) /.exec(message)?.[1];
      if (/^(?:\n| OK)/.test(message) || (name !== undefined && solved.has(name))) return "answers";
      solve = false;
    }
    if (ANSWER.test(message)) {
      if (/^%(?:solve|define)/.test(message)) solve = true;
      else query = true;
      return "answers";
    }
    return THEOREM.test(message) ? "theorems" : "signature";
  };
}

/** The names that the text's `%solve` and `%define` declarations give. */
export function solvedNames(text: string): Set<string> {
  const names = new Set<string>();
  for (const [, name] of code(text).matchAll(/%(?:solve|define)\s+([^\s:=]+)/g))
    if (name) names.add(name);
  return names;
}

/** The text with its comments blanked, each character in its place, up to `%.`, where Twelf ends. */
export function code(text: string): string {
  let out = "";
  let depth = 0;
  for (let at = 0; at < text.length; ) {
    const two = text.slice(at, at + 2);
    if (two === "%{") depth++;
    if (depth > 0) {
      const length = two === "%{" || two === "}%" ? 2 : 1;
      if (two === "}%") depth--;
      out += text.slice(at, at + length).replace(/[^\n]/g, " ");
      at += length;
      continue;
    }
    if (two === "%.") return out + text.slice(at).replace(/[^\n]/g, " ");
    if (/^%[\s%]/.test(two)) {
      const end = text.indexOf("\n", at);
      const stop = end < 0 ? text.length : end;
      out += " ".repeat(stop - at);
      at = stop;
      continue;
    }
    if (text[at] === '"') {
      const string = /^"[^"\n]*"?/.exec(text.slice(at))?.[0] ?? '"';
      out += string;
      at += string.length;
      continue;
    }
    out += text[at];
    at++;
  }
  return out;
}

/** Offsets of a text in UTF-8 bytes, which Twelf counts in, as places in the document. */
export function places(text: string) {
  const lines = text.split("\n");
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const starts = [0];
  for (const line of lines) starts.push((starts.at(-1) ?? 0) + encoder.encode(line).length + 1);
  /** The place of byte `column` of a line, both from 0. */
  const at = (line: number, column: number): Position => {
    const row = Math.min(Math.max(line, 0), lines.length - 1);
    const bytes = encoder.encode(lines[row] ?? "");
    return { line: row, character: decoder.decode(bytes.subarray(0, Math.max(column, 0))).length };
  };
  return {
    at,
    offset: (byte: number): Position => {
      const line = starts.findLastIndex((start) => start <= byte);
      return at(line, byte - (starts[line] ?? 0));
    },
  };
}

/** The places a message names, counted from the reader's code. */
function readable(message: string, firstLine: number): string {
  return message.replace(new RegExp(PLACE, "g"), (_, line, column) =>
    Number(line) > firstLine
      ? `line ${Number(line) - firstLine}, column ${column}`
      : "in the hidden lines before the code",
  );
}

/** An error as a diagnostic; nothing for the count of a declaration's errors, which Twelf adds. */
export function diagnostic(document: string, message: string, firstLine = 0): Diagnostic[] {
  const found = PLACED.exec(message);
  const { at } = places(document);
  if (!found) {
    // Twelf names no place: the first use of what it refuses, or else the first line.
    const refused = UNSAFE.exec(message)?.[1];
    const before = refused ? code(document).split(refused, 1)[0]?.split("\n") : undefined;
    const start = {
      line: before ? before.length - 1 : firstLine,
      character: before?.at(-1)?.length ?? 0,
    };
    return [
      {
        range: {
          start,
          end: { line: start.line, character: start.character + (refused?.length ?? 0) },
        },
        severity: 1,
        source: "twelf",
        message: refused
          ? `Twelf takes ${refused} only with its flag \`unsafe\`, which is off here.`
          : readable(message.replace(/^string:/, ""), firstLine).trim(),
      },
    ];
  }
  const said = message.slice(found[0].length);
  if (/^ \d+ errors? found\s*$/.test(said)) return [];
  const [startLine = 1, startColumn = 1, endLine = 1, endColumn = 1] = found.slice(1).map(Number);
  const start = at(startLine - 1, startColumn - 1);
  let end = at(endLine - 1, endColumn - 1);
  // Mark one character where Twelf marks none.
  if (end.line === start.line && end.character <= start.character)
    end = { line: start.line, character: start.character + 1 };
  return [
    {
      range: { start, end },
      severity: 1,
      source: "twelf",
      message: readable(said, firstLine).trim(),
    },
  ];
}

/** Why Twelf stopped, from what it wrote to standard error and from the error that ended it. */
export function reason(error: unknown, stderr: string): string {
  const text = String((error as { message?: unknown } | null)?.message ?? error);
  if (/out of memory|heap/i.test(stderr) || /memory|allocation/i.test(text))
    return "it needs more memory than it may use";
  return stderr.trim().split("\n")[0] || text.split("\n")[0] || text;
}

/** Twelf stopped before the end of the text, and why. */
export const stopped = (why: string, line = 0): Diagnostic => ({
  range: { start: { line, character: 0 }, end: { line, character: 0 } },
  severity: 1,
  source: "twelf",
  message: `Twelf stopped: ${why}.`,
});
