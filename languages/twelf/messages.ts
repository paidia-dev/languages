/**
 * What Twelf says, sorted: errors with places in the document, the answers of queries, and what it
 * proved about the signature. Twelf hands its messages over one by one, so each kind but an error is
 * known by how its first message begins.
 */
import type { Diagnostic, Position } from "@paidia/worker";

export interface Message {
  text: string;
  /** The last line Twelf had read, from 1: the declaration that the message is about ends there. */
  line: number;
  /** Whether it is about the lines before the reader's code. */
  hidden: boolean;
  error: boolean;
  /** Printed straight to stdout: what a `%solve` or a `%define` defines, and what `%fquery` says. */
  loose?: boolean;
}

/** What a message belongs to. */
export type Part = "signature" | "answers" | "theorems" | "error";

/** A place as Twelf writes it: `string:3.7-3.11`, lines and columns from 1, columns in bytes. */
const PLACE = /string:(\d+)\.(\d+)-(\d+)\.(\d+)/;
const PLACED = new RegExp(`^${PLACE.source} Error: \\n`);
/** What Twelf refuses unless its flag `unsafe` is on. */
const UNSAFE = /(%\w+) not safe: Toggle `unsafe' flag/;

const ANSWER = /^%(?:query|querytabled|solve|define)\b/;
const THEOREM =
  /^%(?:mode|unique|worlds|covers|total|terminates|reduces|theorem|prove|establish|assert|QED)\b/;

/**
 * A message as sml/paidia.sml writes it. An error has a mark if it ended the check, and a place if it
 * is one of the several that a declaration can have.
 */
export function read(written: string, hidden = false): Message {
  const at = written.indexOf("\x03") + 1;
  const marked = written[at] === "\x01";
  const text = written.slice(marked ? at + 1 : at);
  return {
    text,
    line: Number.parseInt(written, 10),
    hidden,
    error: marked || PLACED.test(text),
  };
}

/** Sorts the messages of one check, in their order. */
export function sorter() {
  // The messages of a query run from `%query` to a line of underscores; those of a `%solve` from
  // there to the last constant it defines.
  let query = false;
  let solve = false;
  return ({ text, error, loose }: Message): Part => {
    if (error) return "error";
    if (loose) return solve || /^(?:%fquery|Delphin:)/.test(text) ? "answers" : "signature";
    if (query) {
      if (text.startsWith("____")) query = false;
      return "answers";
    }
    if (solve) {
      if (/^(?:\n| OK)/.test(text)) return "answers";
      solve = false;
    }
    if (ANSWER.test(text)) {
      if (/^%(?:solve|define)/.test(text)) solve = true;
      else query = true;
      return "answers";
    }
    return THEOREM.test(text) ? "theorems" : "signature";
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

/** The full stop that ends a declaration, not one inside a name such as `list.nil`. */
const STOP = /\.(?![^\s:.()[\]{}%"])/g;

/**
 * What Twelf had read last when it had read as far as `line`, from 1: the declaration that ends there,
 * or later if none does, with the others that end on its last line. Undefined after the last one.
 */
export function declared(document: string, line: number): Diagnostic["range"] | undefined {
  const text = code(document);
  const position = (offset: number): Position => {
    const before = text.slice(0, offset).split("\n");
    return { line: before.length - 1, character: before.at(-1)?.length ?? 0 };
  };
  let from = 0;
  let range: Diagnostic["range"] | undefined;
  for (const { index } of text.matchAll(STOP)) {
    const end = position(index + 1);
    if (range && end.line > range.end.line) break;
    if (range) range.end = end;
    else if (end.line >= line - 1)
      range = { start: position(from + text.slice(from).search(/\S/)), end };
    from = index + 1;
  }
  return range;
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
export function diagnostic(document: string, { text, line }: Message, firstLine = 0): Diagnostic[] {
  const found = PLACED.exec(text);
  const { at } = places(document);
  if (!found) {
    // Twelf names no place.
    const refused = UNSAFE.exec(text)?.[1];
    return [
      {
        range: declared(document, line) ?? lineStart(firstLine),
        severity: 1,
        source: "twelf",
        message: refused
          ? `Twelf takes ${refused} only with its flag \`unsafe\`, which is off here.`
          : readable(text.replace(/^string:/, ""), firstLine).trim(),
      },
    ];
  }
  const said = text.slice(found[0].length);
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

const lineStart = (line: number): Diagnostic["range"] => ({
  start: { line, character: 0 },
  end: { line, character: 0 },
});

/** Twelf stopped before the end of the text, and why: at the declaration that ends on `line`. */
export const stopped = (
  document: string,
  why: string,
  line: number | undefined,
  firstLine = 0,
): Diagnostic => ({
  range: (line && declared(document, line)) || lineStart(firstLine),
  severity: 1,
  source: "twelf",
  message: `Twelf stopped: ${why}.`,
});
