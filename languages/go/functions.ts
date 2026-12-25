/**
 * The functions that a Go file declares, with what a file of tests says of them outside its code: the
 * comments in an example's body, as Go's own `go/ast` groups and reads them. No more of the language is
 * read: a mistake in the file is the compiler's to say.
 */

export interface GoFunction {
  name: string;
  /** Its line in the file, from 1. */
  line: number;
  generic: boolean;
  /** Its parameters without spaces and comments: `t*testing.T`. */
  parameters: string;
  /** Whether it returns something. */
  returns: boolean;
  /** The groups of comments in its body, in order, each as its text. */
  comments: string[];
}

interface Token {
  text: string;
  at: number;
  line: number;
}

/** A comment, a string, a rune, a name, or one character of anything else. */
const TOKEN =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|"(?:[^"\\\n]|\\.)*"|`[^`]*`|'(?:[^'\\\n]|\\.)*'|[\p{L}_][\p{L}\p{Nd}_]*|\S/gu;
const NAME = /^[\p{L}_]/u;
/** `//go:noinline`, `//line`: for a tool, no text. */
const DIRECTIVE = /^(?:line |extern |export |[a-z0-9]+:[a-z0-9])/;

const linesIn = (text: string): number => text.split("\n").length - 1;

/** What a group of comments says: no marks, no space at a line's end, no two empty lines in a row. */
function textOf(comments: string[]): string {
  const lines = comments.flatMap((comment) => {
    if (comment.startsWith("/*")) return comment.slice(2, -2).split("\n");
    const text = comment.slice(2);
    return !text.startsWith(" ") && DIRECTIVE.test(text) ? [] : [text.replace(/^ /, "")];
  });
  return lines
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+|\n+$/g, "");
}

export function functionsOf(text: string): GoFunction[] {
  const tokens: Token[] = [];
  const groups: { comments: string[]; at: number; end: number; last: number; reach: number }[] = [];
  let line = 1;
  let read = 0;
  for (const { 0: found, 1: comment, index: at } of text.matchAll(TOKEN)) {
    line += linesIn(text.slice(read, at));
    const last = line + linesIn(found);
    if (comment === undefined) tokens.push({ text: found, at, line });
    else {
      const group = groups.at(-1);
      const before = tokens.at(-1);
      const joins =
        group !== undefined && group.at > (before?.at ?? -1) && line <= group.last + group.reach;
      if (joins) {
        group.comments.push(comment);
        group.end = at + found.length;
        group.last = last;
      } else {
        // One behind code goes on in its own line only; one of its own, in the line below.
        const reach = before?.line === line ? 0 : 1;
        groups.push({ comments: [comment], at, end: at + found.length, last, reach });
      }
    }
    line = last;
    read = at + found.length;
  }

  /** The index of the bracket that closes the one at `from`; the end of the file without one. */
  const closing = (from: number): number => {
    let depth = 0;
    for (let i = from; i < tokens.length; i++) {
      const bracket = tokens[i]?.text ?? "";
      if ("([{".includes(bracket)) depth++;
      else if (")]}".includes(bracket) && --depth === 0) return i;
    }
    return tokens.length;
  };

  const functions: GoFunction[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const { text: word, line: own } = tokens[i] as Token;
    if ("([{".includes(word)) i = closing(i);
    // A function's type or value stands behind something in its line, or behind a `=`.
    const before = tokens[i - 1];
    const declares =
      word === "func" &&
      (before === undefined || before.text === ";" || (before.line < own && before.text !== "="));
    const name = tokens[i + 1]?.text ?? "";
    if (!declares || !NAME.test(name)) continue;
    const generic = tokens[i + 2]?.text === "[";
    const open = generic ? closing(i + 2) + 1 : i + 2;
    const close = closing(open);
    const body = close + 1;
    const next = tokens[body];
    const returns = next?.text !== "{" && next?.line === tokens[close]?.line;
    const start = next?.text === "{" ? next.at : text.length;
    const end = tokens[closing(body)]?.at ?? text.length;
    functions.push({
      name,
      line: own,
      generic,
      parameters: tokens
        .slice(open + 1, close)
        .map((token) => token.text)
        .join(""),
      returns,
      comments: groups
        .filter((group) => group.at > start && group.end <= end)
        .map(({ comments }) => textOf(comments)),
    });
    i = close;
  }
  return functions;
}
