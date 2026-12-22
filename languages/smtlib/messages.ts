/**
 * Where Z3's messages belong in the document, and what the package says beside Z3's answers.
 */
import type { Message } from "./engine.ts";
import { type Piece, type Span, tokenize } from "./reader.ts";

/** How long one command of a run may take: a check-sat then answers `unknown`. */
export const LIMIT_MS = 20_000;

const seconds = (ms: number) => `${Math.round(ms / 1000)} seconds`;

/** The index in `line` of its byte `column` in UTF-8. */
function indexOfByte(line: string, column: number): number {
  let bytes = 0;
  let index = 0;
  for (const c of line) {
    if (bytes >= column) break;
    const code = c.codePointAt(0) as number;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    index += c.length;
  }
  return index;
}

/**
 * The part of the document a message is about: the token at the place Z3 gives, or the list that
 * opens or closes there (Z3 names an application by its end). Z3 counts lines from 1. It counts a line's columns from 1 on the first line and
 * after a line break inside a string or a quoted symbol, from 0 after any other.
 */
export function placeOf(text: string, piece: Piece, place: Message["place"]): Span {
  const own = text.slice(piece.start, piece.end);
  if (!place) return { start: piece.start, end: piece.end };
  const tokens = tokenize(own);
  let lineStart = 0;
  for (let line = 1; line < place.line; line++) {
    const next = own.indexOf("\n", lineStart);
    if (next < 0) break;
    lineStart = next + 1;
  }
  const lineEnd = own.indexOf("\n", lineStart);
  const line = own.slice(lineStart, lineEnd < 0 ? undefined : lineEnd);
  const fromOne =
    lineStart === 0 ||
    tokens.some((t) => t.type !== "comment" && t.start < lineStart && lineStart <= t.end - 1);
  const offset = Math.min(
    lineStart + indexOfByte(line, Math.max(0, place.column - (fromOne ? 1 : 0))),
    own.length,
  );
  const at = tokens.find((t) => t.type !== "comment" && t.start <= offset && offset < t.end);
  // Past the last token (an unclosed command): the last one.
  const token = at ?? tokens.filter((t) => t.type !== "comment" && t.end <= offset).at(-1);
  if (!token) return { start: piece.start, end: piece.end };
  if (token.type !== "open" && token.type !== "close")
    return { start: piece.start + token.start, end: piece.start + token.end };
  // The list this parenthesis opens or closes.
  let { start, end } = token;
  const open: number[] = [];
  for (const t of tokens) {
    if (t.type === "open") open.push(t.start);
    else if (t.type === "close") {
      const from = open.pop();
      if (from === undefined || (t !== token && from !== token.start)) continue;
      start = from;
      end = t.end;
      break;
    }
  }
  return { start: piece.start + start, end: piece.start + end };
}

/** What stopped a command Z3 calls cancelled: this package's limit, or one of the script's own. */
const stopped = (elapsed: number, limit: number): string =>
  elapsed >= limit * 0.9
    ? `stopped at the time limit of ${seconds(limit)}`
    : "stopped at a limit the script sets";

const CANCELLED = /^(canceled|cancelled|timeout|interrupted.*|max\. resource limit exceeded)$/;

/** Z3's message, without its list of every option, and a cancelled command's in plain words. */
export const wording = (message: string, elapsed: number, limit: number): string =>
  CANCELLED.test(message.trim())
    ? stopped(elapsed, limit)
    : message.replace(/\nLegal parameters are:[\s\S]*$/, "").trim();

/** Why a check-sat gave `unknown`: Z3's reason, in plain words where it is a limit. */
export function whyUnknown(reason: string, elapsed: number, limit: number): string {
  const text = reason.replace(/^\((.*)\)$/s, "$1").trim();
  if (CANCELLED.test(text)) return stopped(elapsed, limit);
  if (/\bmemout$|out of memory|max\. memory/.test(text)) return "stopped at the memory limit";
  const own = text.replace(/^smt tactic failed to show goal to be sat\/unsat /, "");
  return own.replace(/^\((.*)\)$/s, "$1") || "Z3 gives no reason";
}
