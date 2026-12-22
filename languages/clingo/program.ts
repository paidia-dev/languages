/**
 * A clingo program as the editor needs it: its tokens, its statements, and the predicates each
 * statement defines and uses. clingo's own parser finds the errors (check.ts); this reading is
 * lenient, as a program under the cursor is rarely finished.
 */
import type { Position, Range } from "@paidia/protocol";

export type TokenKind =
  | "comment"
  | "string"
  | "script"
  | "directive"
  | "name"
  | "variable"
  | "number"
  | "function"
  | "symbol";

export interface Token {
  kind: TokenKind;
  text: string;
  start: number;
  end: number;
}

const PATTERNS: [TokenKind, RegExp][] = [
  ["script", /#script\b[\s\S]*?(?:#end\b\s*\.?|$)/y],
  ["comment", /(?:%(?!\*)|#!)[^\n]*/y],
  ["string", /"(?:[^"\\\n]|\\.)*"?/y],
  ["directive", /#[A-Za-z0-9_]+\+?/y],
  ["function", /@[_']*[a-z][A-Za-z0-9_']*/y],
  ["number", /0x[0-9A-Fa-f]+|0o[0-7]+|0b[01]+|\d+/y],
  ["name", /[_']*[a-z][A-Za-z0-9_']*/y],
  ["variable", /[_']*[A-Z][A-Za-z0-9_']*|_/y],
  ["symbol", /:-|:~|\.\.|\*\*|[<>!]=|==|\S/y],
];

/** The end of a block comment, which may hold others. */
function endOfComment(text: string, start: number): number {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text.startsWith("%*", i)) {
      depth++;
      i++;
    } else if (text.startsWith("*%", i)) {
      depth--;
      i++;
      if (depth === 0) return i + 1;
    }
  }
  return text.length;
}

export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  while (at < text.length) {
    if (/\s/.test(text[at] as string)) {
      at++;
      continue;
    }
    let token: Token | undefined;
    if (text.startsWith("%*", at)) {
      const end = endOfComment(text, at);
      token = { kind: "comment", text: text.slice(at, end), start: at, end };
    } else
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

/** A predicate where a statement names it. */
export interface Mention {
  /** `colour/2`. */
  signature: string;
  name: string;
  token: Token;
  /** In the head of a rule: the statement says when the atom holds. */
  defines: boolean;
}

export interface Statement {
  tokens: Token[];
  start: number;
  end: number;
  /** The comment lines right above it. */
  comment: string;
  mentions: Mention[];
}

/** Directives whose first part is a signature or an atom, or terms, rather than a rule's body. */
const HEADS = new Set(["#external", "#show", "#project", "#heuristic", "#edge", "#defined"]);

/**
 * How many arguments follow the name at `i`, and the index of the token after them. `apart`: the
 * parenthesis may stand away from the token at `i`.
 */
function argumentsAt(tokens: Token[], i: number, apart = false): { arity: number; next: number } {
  if (tokens[i + 1]?.text !== "(" || (!apart && tokens[i + 1]?.start !== tokens[i]?.end))
    return { arity: 0, next: i + 1 };
  let depth = 0;
  let arity = 0;
  // The first of several pooled argument lists, `p(1,2;3,4)`, is the one counted.
  let pooled = false;
  let empty = true;
  let at = i + 1;
  for (; at < tokens.length; at++) {
    const { text } = tokens[at] as Token;
    if (text === "(") depth++;
    else if (text === ")") {
      if (--depth === 0) break;
    } else {
      empty = false;
      if (depth === 1 && text === ";") pooled = true;
      if (depth === 1 && text === "," && !pooled) arity++;
    }
  }
  return { arity: empty ? 0 : arity + 1, next: at + 1 };
}

const operator = (token: Token | undefined) =>
  /^(?:[<>]=?|!=|==?|[-+*/\\^?~|]|\*\*|\.\.|@)$/.test(token?.text ?? "");

/** The predicates a statement names. */
function mentionsOf(tokens: Token[]): Mention[] {
  const mentions: Mention[] = [];
  const first = tokens[0]?.text ?? "";
  if (["#const", "#program", "#include", "#theory", "#script"].includes(first)) return mentions;
  const arrow = tokens.findIndex((t) => t.text === ":-" || t.text === ":~");
  const directive = tokens[0]?.kind === "directive" && HEADS.has(first);
  const rule = !directive && !/^#(?:min|max)imi[sz]e$/.test(first) && first !== ":~";
  /** What follows a colon inside braces, up to the next `;`, is a condition. */
  let condition = false;
  let depth = 0;
  // In `#sum { W,I : in(I) }` the terms before the colon are no atoms.
  const terms: number[] = [];
  for (let i = 0; i < tokens.length; ) {
    const token = tokens[i] as Token;
    const inHead = arrow < 0 || i < arrow;
    if (token.text === "{") {
      const before = tokens[i - 1];
      depth++;
      if (before?.kind === "directive" || (!rule && !directive)) terms.push(depth);
      condition = false;
    } else if (token.text === "}") {
      if (terms.at(-1) === depth) terms.pop();
      depth--;
      condition = false;
    } else if (token.text === ":") condition = true;
    else if (token.text === ";" || token.text === ":-") condition = false;
    // The weights after a weak constraint are terms, as is all in parentheses.
    if (token.text === "[") break;
    if (token.text === "(") {
      i = argumentsAt(tokens, i - 1, true).next;
      continue;
    }
    if (token.kind === "function" || tokens[i - 1]?.text === "&") {
      i = argumentsAt(tokens, i).next;
      continue;
    }
    if (token.kind !== "name" || token.text === "not") {
      i++;
      continue;
    }
    const negated = tokens[i - 1]?.text === "-" && !operator(tokens[i - 2]);
    const sign = negated ? "-" : "";
    // `p/2' after #show, #defined and #project names a signature.
    if (directive && tokens[i + 1]?.text === "/" && tokens[i + 2]?.kind === "number") {
      mentions.push({
        signature: `${sign}${token.text}/${tokens[i + 2]?.text}`,
        name: token.text,
        token,
        defines: first === "#defined",
      });
      i += 3;
      continue;
    }
    const { arity, next } = argumentsAt(tokens, i);
    const isTerm = terms.length > 0 && terms.at(-1) === depth && !condition;
    // A name beside an operator is a constant: `X = n'.
    const constant =
      arity === 0 && (operator(tokens[next]) || (operator(tokens[i - 1]) && !negated));
    // `#show f(X) : p(X).' shows terms.
    const shown = first === "#show" && !condition;
    if (!isTerm && !constant && !shown)
      mentions.push({
        signature: `${sign}${token.text}/${arity}`,
        name: token.text,
        token,
        defines: (rule && inHead && !condition) || (first === "#external" && !condition),
      });
    i = next;
  }
  return mentions;
}

/** The statements of a program, the last one perhaps unfinished. */
export function readProgram(text: string): Statement[] {
  const statements: Statement[] = [];
  let current: Token[] = [];
  let comments: Token[] = [];
  const close = () => {
    const [first] = current;
    const last = current.at(-1);
    if (!first || !last) return;
    // Only comments on the lines right above belong to a statement.
    let above = first.start;
    const own: string[] = [];
    for (const comment of [...comments].reverse()) {
      if (!/^[ \t]*\n[ \t]*$/.test(text.slice(comment.end, above))) break;
      const lineStart = text.lastIndexOf("\n", comment.start - 1) + 1;
      if (text.slice(lineStart, comment.start).trim() !== "") break;
      own.unshift(comment.text.replace(/^%\*+|\*+%$|^%+|^#!/g, "").trim());
      above = comment.start;
    }
    statements.push({
      tokens: current,
      start: first.start,
      end: last.end,
      comment: own.join("\n"),
      mentions: mentionsOf(current),
    });
    current = [];
    comments = [];
  };
  for (const token of tokenize(text)) {
    if (token.kind === "comment") {
      if (current.length === 0) comments.push(token);
      continue;
    }
    current.push(token);
    // A weak constraint's weight follows its full stop: `:~ in(I). [1@2]'.
    if (token.text === "[" && current.length === 1) {
      const last = statements.pop();
      if (last) {
        current = [...last.tokens, token];
        comments = [];
      }
      continue;
    }
    const weighted = token.text === "]" && current.some((t) => t.text === ".");
    if (token.kind === "script" || token.text === "." || weighted) close();
  }
  close();
  return statements;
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
