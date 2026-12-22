/**
 * A MiniZinc model as the editor needs it: its tokens and what it declares. MiniZinc itself finds
 * the errors (check.ts); this reading is lenient, as a model under the cursor is rarely finished.
 * It also reads the documentation of MiniZinc's library (library.ts), which is written the same.
 */
import type { Position, Range } from "@paidia/protocol";

export type TokenKind = "comment" | "string" | "name" | "number" | "symbol";

export interface Token {
  kind: TokenKind;
  text: string;
  start: number;
  end: number;
}

const PATTERNS: [TokenKind, RegExp][] = [
  ["comment", /%[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/y],
  ["string", /"(?:[^"\\\n]|\\.)*"?/y],
  // A quoted name may be an operator: '+'.
  ["name", /'[^'\n]*'|\$*[A-Za-z_][A-Za-z0-9_]*/y],
  ["number", /0x[0-9A-Fa-f]+|0o[0-7]+|0b[01]+|\d+(?:\.(?!\.)\d+)?(?:[eE][-+]?\d+)?/y],
  ["symbol", /<->|->|<-|\.\.|::|\/\\|\\\/|\+\+|\[\||\|\]|[<>!=]=|<>|\S/y],
];

export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  while (at < text.length) {
    if (/\s/.test(text[at] as string)) {
      at++;
      continue;
    }
    let token: Token | undefined;
    for (const [kind, pattern] of PATTERNS) {
      pattern.lastIndex = at;
      const found = pattern.exec(text)?.[0];
      if (!found) continue;
      token = { kind, text: found, start: at, end: at + found.length };
      break;
    }
    if (!token) break;
    tokens.push(token);
    at = token.end;
  }
  return tokens;
}

export interface Declaration {
  name: string;
  kind: "variable" | "parameter" | "function" | "type";
  /** The declaration without its value or body: `var 1..n: x`. */
  signature: string;
  token: Token;
  /** The comment above it, or after it on its line. */
  comment: string;
  /** The names of a function's arguments, or the values of an enumeration. */
  members: string[];
}

const OPEN = new Set(["(", "[", "{", "[|"]);
const CLOSE = new Set([")", "]", "}", "|]"]);
/** Words an item begins with that declares nothing. */
const OTHER = new Set(["include", "constraint", "solve", "output"]);
const CALLABLE = new Set(["predicate", "test", "function", "annotation"]);

/** The parts of `tokens` between commas that no bracket holds. */
function commas(tokens: Token[]): Token[][] {
  const parts: Token[][] = [[]];
  let depth = 0;
  for (const token of tokens) {
    if (OPEN.has(token.text)) depth++;
    else if (CLOSE.has(token.text)) depth--;
    if (depth === 0 && token.text === ",") parts.push([]);
    else parts.at(-1)?.push(token);
  }
  return parts;
}

/** What one item declares. `text` is the whole model. */
function declared(tokens: Token[], text: string, comment: string): Declaration | undefined {
  const [first] = tokens;
  if (!first || OTHER.has(first.text)) return undefined;
  // The item ends, for a signature, at its value, its body or its annotations.
  let depth = 0;
  let colon = -1;
  let end = tokens.length;
  for (const [i, token] of tokens.entries()) {
    if (OPEN.has(token.text)) depth++;
    else if (CLOSE.has(token.text)) depth--;
    else if (depth > 0) continue;
    else if (token.text === ":" && colon < 0) colon = i;
    else if (token.text === "=" || token.text === "::") {
      end = i;
      break;
    }
  }
  const head = tokens.slice(0, end);
  const last = head.at(-1);
  if (!last) return undefined;
  const signature = text
    .slice(first.start, last.end)
    .replace(/%[^\n]*/g, "")
    .replace(/\s+/g, " ");
  const callable = CALLABLE.has(first.text);
  const type = first.text === "enum" || first.text === "type";
  const at = type || (callable && first.text !== "function") ? 1 : colon + 1;
  const token = head[at];
  if (token?.kind !== "name" || (at === 0 && !callable)) return undefined;
  let members: string[] = [];
  if (callable && head[at + 1]?.text === "(")
    members = commas(head.slice(at + 2, -1)).flatMap((argument) => {
      const name = argument.findLast((t) => t.kind === "name");
      return name ? [name.text] : [];
    });
  if (first.text === "enum")
    members = tokens
      .slice(end + 1)
      .filter((t, i, all) => t.kind === "name" && all[i + 1]?.text !== "(")
      .map((t) => t.text);
  const kind = type
    ? "type"
    : callable
      ? "function"
      : head.slice(0, at).some((t) => t.text === "var" || t.text === "any")
        ? "variable"
        : "parameter";
  return { name: token.text, kind, signature, token, comment, members };
}

/** The text of a comment without its marks. */
export const plainComment = (text: string) =>
  text
    .replace(/^\/\*+|\*+\/$/g, "")
    .replace(/^%+/, "")
    .trim();

/** What the model declares, in its order. */
export function readModel(text: string): Declaration[] {
  const declarations: Declaration[] = [];
  let item: Token[] = [];
  let comments: Token[] = [];
  /** The last declaration and where its item ended, for a comment on the same line. */
  let last: { declaration: Declaration | undefined; end: number } | undefined;
  const close = (end: number) => {
    const [first] = item;
    if (!first) return;
    let above = first.start;
    const own: string[] = [];
    for (const comment of [...comments].reverse()) {
      if (!/^[ \t]*\n[ \t]*$/.test(text.slice(comment.end, above))) break;
      own.unshift(plainComment(comment.text));
      above = comment.start;
    }
    const declaration = declared(item, text, own.join("\n").trim());
    if (declaration) declarations.push(declaration);
    last = { declaration, end };
    item = [];
    comments = [];
  };
  for (const token of tokenize(text)) {
    if (token.kind === "comment") {
      if (item.length > 0) continue;
      const beside = last && !text.slice(last.end, token.start).includes("\n");
      if (!beside) comments.push(token);
      else if (last?.declaration?.comment === "")
        last.declaration.comment = plainComment(token.text);
    } else if (token.text === ";") close(token.end);
    else item.push(token);
  }
  close(text.length);
  return declarations;
}

/** The token at an offset, or the one that ends there. */
export function tokenAt(tokens: Token[], offset: number): Token | undefined {
  const inside = tokens.find((t) => t.start <= offset && offset < t.end);
  if (inside && inside.kind !== "symbol") return inside;
  return tokens.find((t) => t.end === offset && t.kind !== "symbol") ?? inside;
}

export function offsetAt(text: string, { line, character }: Position): number {
  let start = 0;
  for (let i = 0; i < line; i++) {
    const next = text.indexOf("\n", start);
    if (next < 0) return text.length;
    start = next + 1;
  }
  const end = text.indexOf("\n", start);
  return Math.min(start + character, end < 0 ? text.length : end);
}

export function rangeOf(text: string, start: number, end: number): Range {
  const at = (offset: number): Position => {
    const before = text.slice(0, offset);
    const line = before.split("\n").length - 1;
    return { line, character: offset - (before.lastIndexOf("\n") + 1) };
  };
  return { start: at(start), end: at(end) };
}
