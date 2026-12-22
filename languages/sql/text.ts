/**
 * SQLite's lexical structure, as far as the editor needs it: tokens with their
 * offsets, and LSP positions. Offsets count UTF-16 code units, as LSP and the
 * editor do.
 */

export type TokenKind =
  | "word" // a keyword or an unquoted name
  | "quoted" // "name", `name` or [name]
  | "string" // 'text'
  | "number"
  | "param" // ?, ?1, :name, @name, $name
  | "punct"
  | "comment";

export interface Token {
  kind: TokenKind;
  start: number;
  end: number;
  /** The source text of the token. */
  text: string;
}

const SPACE = /\s/;
const WORD_START = /[A-Za-z_\u0080-￿]/;
const WORD_PART = /[A-Za-z0-9_$\u0080-￿]/;
const OPERATORS = ["->>", "->", "<=", ">=", "<>", "!=", "==", "||", "<<", ">>"];

/** The end of the quoted run that starts at `i`; `close` is escaped by doubling it. A missing close ends at the text's end. */
function quotedEnd(text: string, i: number, close: string): number {
  let j = i + 1;
  while (j < text.length) {
    if (text[j] === close) {
      if (text[j + 1] === close) j += 2;
      else return j + 1;
    } else j++;
  }
  return text.length;
}

/** Every token of `text` from `from` to `to`, comments included. */
export function tokenize(text: string, from = 0, to = text.length): Token[] {
  const tokens: Token[] = [];
  const push = (kind: TokenKind, start: number, end: number) =>
    tokens.push({ kind, start, end, text: text.slice(start, end) });
  let i = from;
  while (i < to) {
    const c = text[i] ?? "";
    const n = text[i + 1];
    if (SPACE.test(c)) i++;
    else if (c === "-" && n === "-") {
      let j = i + 2;
      while (j < to && text[j] !== "\n") j++;
      push("comment", i, j);
      i = j;
    } else if (c === "/" && n === "*") {
      const close = text.indexOf("*/", i + 2);
      const j = close === -1 || close + 2 > to ? to : close + 2;
      push("comment", i, j);
      i = j;
    } else if (c === "'") {
      const j = Math.min(quotedEnd(text, i, "'"), to);
      push("string", i, j);
      i = j;
    } else if (c === '"' || c === "`") {
      const j = Math.min(quotedEnd(text, i, c), to);
      push("quoted", i, j);
      i = j;
    } else if (c === "[") {
      const close = text.indexOf("]", i + 1);
      const j = close === -1 || close + 1 > to ? to : close + 1;
      push("quoted", i, j);
      i = j;
    } else if (WORD_START.test(c)) {
      let j = i + 1;
      while (j < to && WORD_PART.test(text[j] ?? "")) j++;
      push("word", i, j);
      i = j;
    } else if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(n ?? ""))) {
      let j = i + 1;
      while (j < to && /[0-9A-Za-z_.]/.test(text[j] ?? "")) {
        // An exponent's sign belongs to the number: 1e-5.
        const hex = /^0[xX]/.test(text.slice(i, j));
        if (!hex && /[eE]/.test(text[j] ?? "") && /[+-]/.test(text[j + 1] ?? "")) j++;
        j++;
      }
      push("number", i, Math.min(j, to));
      i = Math.min(j, to);
    } else if (c === "?" || c === ":" || c === "@" || c === "$") {
      let j = i + 1;
      while (j < to && WORD_PART.test(text[j] ?? "")) j++;
      push(j > i + 1 || c === "?" ? "param" : "punct", i, j);
      i = j;
    } else {
      const op = OPERATORS.find((o) => text.startsWith(o, i));
      const j = i + (op ? op.length : 1);
      push("punct", i, j);
      i = j;
    }
  }
  return tokens;
}

/** The name a word or quoted token stands for, lower-cased: `"A b"` is `a b`. */
export function nameOf(token: Token): string | undefined {
  return token.kind === "string" ? undefined : textOf(token)?.toLowerCase();
}

/** What a word or a token in quotes says: `'it''s'` is `it's`. */
export function textOf(token: Token): string | undefined {
  if (token.kind === "word") return token.text;
  if (token.kind !== "quoted" && token.kind !== "string") return undefined;
  const open = token.text[0] ?? "";
  const close = open === "[" ? "]" : open;
  const body =
    token.text.endsWith(close) && token.text.length > 1
      ? token.text.slice(1, -1)
      : token.text.slice(1);
  return open === "[" ? body : body.split(open + open).join(open);
}

/** The offset of `text` from `i` on, past whitespace, comments and (if asked) semicolons. */
export function skipTrivia(text: string, i: number, semicolons = false): number {
  let j = i;
  for (;;) {
    const c = text[j];
    if (c !== undefined && (SPACE.test(c) || (semicolons && c === ";"))) j++;
    else if (c === "-" && text[j + 1] === "-") {
      while (j < text.length && text[j] !== "\n") j++;
    } else if (c === "/" && text[j + 1] === "*") {
      const close = text.indexOf("*/", j + 2);
      j = close === -1 ? text.length : close + 2;
    } else return j;
  }
}

/** The offset at which each line of `text` starts. */
export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 13 && text.charCodeAt(i + 1) === 10) i++;
    if (c === 10 || c === 13) starts.push(i + 1);
  }
  return starts;
}

export interface Position {
  line: number;
  character: number;
}

export interface Range {
  start: Position;
  end: Position;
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

/** The offset of a position; a line past the end is the last line, a column past its end is its end. */
export function offsetAt(text: string, starts: number[], position: Position): number {
  const line = Math.min(Math.max(position.line, 0), starts.length - 1);
  const start = starts[line] ?? 0;
  const next = starts[line + 1] ?? text.length + 1;
  // The line's end is before its line break, which may be `\r\n`.
  const end = next - 1 - (text[next - 2] === "\r" && text[next - 1] === "\n" ? 1 : 0);
  return Math.min(start + Math.max(position.character, 0), end, text.length);
}

export function rangeAt(starts: number[], start: number, end: number): Range {
  return { start: positionAt(starts, start), end: positionAt(starts, end) };
}
