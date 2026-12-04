/**
 * A lexer for Standard ML that keeps what SOSML's does not: where each token
 * is. SOSML's tokens carry no positions and its errors name none, so the
 * package's editor features (diagnostics, hover, the range of a declaration)
 * come from this lexer's offsets, matched to SOSML's tokens by index
 * (analyse.ts checks that the two lexers agree on the token texts).
 *
 * Comments are skipped, as SOSML's lexer drops them. Follows the Definition
 * of Standard ML (1997), chapter 2: reserved words, identifiers (alphanumeric,
 * symbolic, long), type variables, numeric, string and character constants.
 */

export interface Token {
  /** The token's source text. */
  text: string;
  /** Offset of the first character. */
  start: number;
  /** Offset after the last character. */
  end: number;
  kind: "keyword" | "id" | "longid" | "tyvar" | "number" | "string" | "char";
}

export interface LexError {
  message: string;
  start: number;
  end: number;
}

export interface Lexed {
  tokens: Token[];
  /** The first thing that is not a token; the tokens before it are still valid. */
  error?: LexError;
}

/** The reserved words made of letters, sorted; completion offers them too. */
export const KEYWORDS = [
  "abstype",
  "and",
  "andalso",
  "as",
  "case",
  "datatype",
  "do",
  "else",
  "end",
  "exception",
  "fn",
  "fun",
  "handle",
  "if",
  "in",
  "infix",
  "infixr",
  "let",
  "local",
  "nonfix",
  "of",
  "op",
  "open",
  "orelse",
  "raise",
  "rec",
  "then",
  "type",
  "val",
  "with",
  "withtype",
  "while",
  "eqtype",
  "functor",
  "include",
  "sharing",
  "sig",
  "signature",
  "struct",
  "structure",
  "where",
].sort();
const RESERVED = new Set(KEYWORDS);

/** Reserved words made of symbols. */
const RESERVED_SYMBOLS = new Set([":", "|", "=", "=>", "->", "#", ":>"]);

const SYMBOLIC = "!%&$#+-/:<=>?@\\~`^|*";
const isSymbolic = (c: string | undefined): boolean => c !== undefined && SYMBOLIC.includes(c);
const isDigit = (c: string | undefined): boolean => c !== undefined && c >= "0" && c <= "9";
const isHex = (c: string | undefined): boolean => c !== undefined && /^[0-9a-fA-F]$/.test(c);
const isLetter = (c: string | undefined): boolean => c !== undefined && /^[A-Za-z]$/.test(c);
const isIdentChar = (c: string | undefined): boolean =>
  isLetter(c) || isDigit(c) || c === "'" || c === "_";
const isSpace = (c: string | undefined): boolean =>
  c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f" || c === "\v";

/** The end of the comment that starts at `start`, or -1 if it never ends. */
function commentEnd(text: string, start: number): number {
  let depth = 0;
  let i = start;
  while (i < text.length) {
    if (text.startsWith("(*", i)) {
      depth++;
      i += 2;
    } else if (text.startsWith("*)", i)) {
      depth--;
      i += 2;
      if (depth === 0) return i;
    } else i++;
  }
  return -1;
}

/** The end of the string constant that starts at `start` (at its quote), or -1 if it is not closed or malformed. */
function stringEnd(text: string, start: number): number {
  let i = start + 1;
  while (i < text.length) {
    const c = text[i];
    if (c === '"') return i + 1;
    if (c === "\n") return -1;
    if (c === "\\") {
      const next = text[i + 1];
      if (next === undefined) return -1;
      if (isSpace(next)) {
        // A gap: whitespace up to the next backslash.
        i += 1;
        while (isSpace(text[i])) i++;
        if (text[i] !== "\\") return -1;
        i++;
      } else if (next === "^") i += 3;
      else if (next === "u") i += 6;
      else if (isDigit(next)) i += 4;
      else i += 2;
    } else i++;
  }
  return -1;
}

/** The end of a numeric constant at `start`. */
function numberEnd(text: string, start: number): number {
  let i = start;
  if (text[i] === "~") i++;
  if (text[i] === "0" && text[i + 1] === "x" && isHex(text[i + 2])) {
    i += 2;
    while (isHex(text[i])) i++;
    return i;
  }
  if (text[i] === "0" && text[i + 1] === "w") {
    if (text[i + 2] === "x" && isHex(text[i + 3])) {
      i += 3;
      while (isHex(text[i])) i++;
      return i;
    }
    if (isDigit(text[i + 2])) {
      i += 2;
      while (isDigit(text[i])) i++;
      return i;
    }
  }
  while (isDigit(text[i])) i++;
  if (text[i] === "." && isDigit(text[i + 1])) {
    i++;
    while (isDigit(text[i])) i++;
  }
  if (text[i] === "e" || text[i] === "E") {
    let j = i + 1;
    if (text[j] === "~") j++;
    if (isDigit(text[j])) {
      while (isDigit(text[j])) j++;
      i = j;
    }
  }
  return i;
}

/** Lexes `text`; stops at the first lexical error. */
export function lex(text: string): Lexed {
  const tokens: Token[] = [];
  const push = (start: number, end: number, kind: Token["kind"]) =>
    tokens.push({ text: text.slice(start, end), start, end, kind });
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (isSpace(c)) {
      i++;
      continue;
    }
    if (c === "(" && text[i + 1] === "*") {
      const end = commentEnd(text, i);
      if (end < 0)
        return { tokens, error: { message: "Unterminated comment.", start: i, end: text.length } };
      i = end;
      continue;
    }
    if (c === '"') {
      const end = stringEnd(text, i);
      if (end < 0)
        return {
          tokens,
          error: {
            message: "Unterminated or malformed string constant.",
            start: i,
            end: Math.min(
              text.indexOf("\n", i) < 0 ? text.length : text.indexOf("\n", i),
              text.length,
            ),
          },
        };
      push(i, end, "string");
      i = end;
      continue;
    }
    if (c === "#" && text[i + 1] === '"') {
      const end = stringEnd(text, i + 1);
      if (end < 0)
        return {
          tokens,
          error: { message: "Unterminated or malformed character constant.", start: i, end: i + 2 },
        };
      push(i, end, "char");
      i = end;
      continue;
    }
    if (isDigit(c) || (c === "~" && isDigit(text[i + 1]))) {
      const end = numberEnd(text, i);
      push(i, end, "number");
      i = end;
      continue;
    }
    if (c === "'") {
      let end = i + 1;
      if (text[end] === "'") end++;
      const name = end;
      while (isIdentChar(text[end])) end++;
      if (end === name)
        return { tokens, error: { message: "Invalid type variable.", start: i, end } };
      push(i, end, "tyvar");
      i = end;
      continue;
    }
    if (isLetter(c)) {
      // An identifier, perhaps the first of a long identifier `A.B.x`.
      let end = i + 1;
      while (isIdentChar(text[end])) end++;
      let long = false;
      while (text[end] === "." && (isLetter(text[end + 1]) || isSymbolic(text[end + 1]))) {
        long = true;
        end++;
        if (isLetter(text[end])) {
          end++;
          while (isIdentChar(text[end])) end++;
        } else while (isSymbolic(text[end])) end++;
      }
      const word = text.slice(i, end);
      push(i, end, long ? "longid" : RESERVED.has(word) ? "keyword" : "id");
      i = end;
      continue;
    }
    if (text.startsWith("...", i)) {
      push(i, i + 3, "keyword");
      i += 3;
      continue;
    }
    if (
      c === "(" ||
      c === ")" ||
      c === "[" ||
      c === "]" ||
      c === "{" ||
      c === "}" ||
      c === "," ||
      c === ";" ||
      c === "_"
    ) {
      push(i, i + 1, "keyword");
      i++;
      continue;
    }
    if (isSymbolic(c)) {
      let end = i + 1;
      while (isSymbolic(text[end])) end++;
      const word = text.slice(i, end);
      push(i, end, RESERVED_SYMBOLS.has(word) ? "keyword" : "id");
      i = end;
      continue;
    }
    // A character outside the BMP is two UTF-16 units.
    const illegal = String.fromCodePoint(text.codePointAt(i) ?? 0);
    return {
      tokens,
      error: { message: `Illegal character "${illegal}".`, start: i, end: i + illegal.length },
    };
  }
  return { tokens };
}
