/**
 * Places and names in a document's text. The compiler counts characters (code points) in a
 * line where LSP counts UTF-16 units, so a place after an emoji is moved.
 */
import type { Position, Range } from "@paidia/protocol";

const lineOf = (text: string, line: number) => text.split("\n")[line] ?? "";

/** The place as the editor counts, of a place as the compiler counts. */
function utf16Position(text: string, { line, character }: Position): Position {
  const characters = Array.from(lineOf(text, line));
  const before = characters.slice(0, character).join("").length;
  // The compiler may point past the end of a line.
  return { line, character: before + Math.max(0, character - characters.length) };
}

export const utf16Range = (text: string, { start, end }: Range): Range => ({
  start: utf16Position(text, start),
  end: utf16Position(text, end),
});

/** The place as the compiler counts, of a place as the editor counts. */
export const lspPosition = (text: string, { line, character }: Position): Position => ({
  line,
  character: Array.from(lineOf(text, line).slice(0, character)).length,
});

export const lspRange = (text: string, { start, end }: Range): Range => ({
  start: lspPosition(text, start),
  end: lspPosition(text, end),
});

/**
 * The text without its comments, each as many spaces, so that places stay. Dashes before a `}`
 * close a block, and never start a line comment (Idris's Parser.Lexer.Common).
 */
export function withoutComments(text: string): string {
  let depth = 0;
  let clean = "";
  for (const [token] of text.matchAll(
    /"""[\s\S]*?"""|"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\.[^'\n]*)'|\{-\}|\{-(?:-*(?![-}]))?|-\}|--+(?![-}])[^\n]*|[\s\S]/g,
  )) {
    if (token.startsWith("{-")) depth++;
    const comment = depth > 0 || token.startsWith("--");
    clean += comment ? token.replace(/[^\n]/g, " ") : token;
    if (/^\{?-\}$/.test(token) && depth > 0) depth--;
  }
  return clean;
}

/** The module's name, of the header the text starts with; without one it is `Main`. */
export const moduleName = (text: string): string =>
  /^(?:\s|\|\|\|.*\n)*module\s+([\p{L}\p{N}_'.]+)/u.exec(withoutComments(text))?.[1] ?? "Main";

export const compare = (a: Position, b: Position): number =>
  a.line - b.line || a.character - b.character;

/** Whether two ranges touch: a place at the end of a range counts as in it. */
export const touches = (a: Range, b: Range): boolean =>
  compare(a.start, b.end) <= 0 && compare(b.start, a.end) <= 0;

/** The text of a range. */
export function slice(text: string, { start, end }: Range): string {
  const lines = text.split("\n").slice(start.line, end.line + 1);
  return lines
    .map((line, i) =>
      line.slice(
        i === 0 ? start.character : 0,
        i === lines.length - 1 && start.line + i === end.line ? end.character : undefined,
      ),
    )
    .join("\n");
}

/** Idris's reserved words, with those of its declarations. */
export const KEYWORDS =
  "auto case covering data default do else export failing forall if impossible implementation import in infix infixl infixr interface let module mutual namespace of open parameters partial prefix private proof public record rewrite then total using where with".split(
    " ",
  );

/** What is written with operator characters and is no name. */
const RESERVED = new Set([":", "=", "|", "|||", "<-", "->", "=>", "?", "!", "\\", "**", "%", "."]);

/**
 * The names in a text, with where each is: identifiers, with their module when it is written,
 * and operators. A keyword and a reserved sign are none, and neither is what a comment or a
 * literal holds.
 */
export function namesIn(text: string): { name: string; from: number; to: number }[] {
  const names = [];
  for (const { 0: found, index } of withoutComments(text).matchAll(
    /"""[\s\S]*?"""|"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\.[^'\n]*)'|[\p{L}_][\p{L}\p{N}_'.]*|\d[\w.]*|[:!#$%&*+./<=>?@\\^|~-]+/gu,
  )) {
    if (/^["'\d]|^_$/.test(found) || KEYWORDS.includes(found) || RESERVED.has(found)) continue;
    const name = found.replace(/\.+$/, "") || found;
    names.push({ name, from: index, to: index + name.length });
  }
  return names;
}

export const isOperator = (name: string): boolean => /^[:!#$%&*+./<=>?@\\^|~-]/.test(name);

/** How many UTF-16 units are before a place. */
export const offsetOf = (text: string, { line, character }: Position): number =>
  text
    .split("\n")
    .slice(0, line)
    .reduce((sum, before) => sum + before.length + 1, character);
