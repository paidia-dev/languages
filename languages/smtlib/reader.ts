/**
 * SMT-LIB's surface syntax as Z3 scans it: tokens and nested terms with their places, and the
 * script cut into the pieces Z3 is given one by one. It never decides what is an error: Z3 reads
 * every piece itself. Offsets count UTF-16 code units, as the protocol does.
 */
import type { Position, Range } from "@paidia/protocol";

export interface Span {
  start: number;
  end: number;
}

export interface Atom extends Span {
  type: "symbol" | "keyword" | "string" | "number";
  /** The text; a quoted symbol's without its bars. */
  text: string;
}

export interface List extends Span {
  type: "list";
  items: Node[];
  /** Whether its closing parenthesis is there. */
  closed: boolean;
}

export type Node = Atom | List;

/** A top-level command, or text outside any (`node` is then absent), which Z3 is given to refuse. */
export interface Piece extends Span {
  node?: List;
  /** The command's name; empty if it has none. */
  name: string;
}

const SPACE = /\s/;
/** The characters of a symbol as Z3 has them: SMT-LIB's, and the comma. */
const SYMBOL = /[A-Za-z0-9~!@$%^&*_\-+=<>.?/,]/;

export const isSymbolCharacter = (c: string | undefined): boolean =>
  c !== undefined && SYMBOL.test(c);

export interface Token extends Span {
  type: Atom["type"] | "open" | "close" | "comment" | "other";
}

/** The end of the run from `i` that `close` ends (a doubled `"` in a string goes on). */
function quotedEnd(text: string, i: number, close: string): number {
  let j = i + 1;
  while (j < text.length) {
    if (text[j] !== close) j++;
    else if (close === '"' && text[j + 1] === '"') j += 2;
    else return j + 1;
  }
  return text.length;
}

/** Every token of `text`, comments included. */
export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i] as string;
    const start = i;
    let type: Token["type"];
    if (SPACE.test(c)) {
      i++;
      continue;
    }
    if (c === "(" || c === ")") {
      type = c === "(" ? "open" : "close";
      i++;
    } else if (c === ";") {
      type = "comment";
      const end = text.indexOf("\n", i);
      i = end < 0 ? text.length : end;
    } else if (c === "#" && text[i + 1] === "|") {
      type = "comment";
      const end = text.indexOf("|#", i + 2);
      i = end < 0 ? text.length : end + 2;
    } else if (c === '"' || c === "|") {
      type = c === '"' ? "string" : "symbol";
      i = quotedEnd(text, i, c);
    } else if (c === ":" || c === "#" || SYMBOL.test(c)) {
      type =
        c === ":"
          ? "keyword"
          : c === "#" || /^-?[0-9]/.test(text.slice(i, i + 2))
            ? "number"
            : "symbol";
      i++;
      while (isSymbolCharacter(text[i])) i++;
    } else {
      type = "other";
      i++;
    }
    tokens.push({ type, start, end: i });
  }
  return tokens;
}

/** The top-level commands of `text`, and what stands between them. */
export function read(text: string): Piece[] {
  const pieces: Piece[] = [];
  const open: List[] = [];
  let stray: Piece | undefined;
  for (const t of tokenize(text)) {
    if (t.type === "comment") continue;
    const parent = open.at(-1);
    if (t.type === "open") {
      const list: List = { type: "list", start: t.start, end: t.end, items: [], closed: false };
      if (parent) parent.items.push(list);
      else pieces.push({ start: t.start, end: t.end, node: list, name: "" });
      open.push(list);
      stray = undefined;
    } else if (parent && t.type === "close") {
      parent.closed = true;
      parent.end = t.end;
      open.pop();
      const piece = pieces.at(-1) as Piece;
      if (open.length === 0) piece.end = t.end;
    } else if (parent) {
      if (t.type === "other" || t.type === "close") continue;
      const raw = text.slice(t.start, t.end);
      const quoted = raw.startsWith("|");
      const atom: Atom = {
        type: t.type,
        start: t.start,
        end: t.end,
        text: quoted ? raw.slice(1, raw.endsWith("|") && raw.length > 1 ? -1 : undefined) : raw,
      };
      if (open.length === 1 && parent.items.length === 0 && atom.type === "symbol")
        (pieces.at(-1) as Piece).name = atom.text;
      parent.items.push(atom);
    } else if (stray) stray.end = t.end;
    else {
      stray = { start: t.start, end: t.end, name: "" };
      pieces.push(stray);
    }
  }
  // What is not closed ends with the text.
  for (const list of open) list.end = text.length;
  const last = pieces.at(-1);
  if (last && open.length > 0) last.end = text.length;
  return pieces;
}

/**
 * Every list in `node`, itself included, in the text's order. With a stack of its own, as every
 * walk here: scripts that tools write nest terms deeper than a browser's stack.
 */
export function* listsIn(node: Node | undefined): Generator<List> {
  const rest = node ? [node] : [];
  for (let next = rest.pop(); next; next = rest.pop()) {
    if (next.type !== "list") continue;
    yield next;
    for (let i = next.items.length - 1; i >= 0; i--) rest.push(next.items[i] as Node);
  }
}

/** The terms `(! term :named name)` anywhere in `node`, in the text's order of the names. */
export function namedTerms(node: Node | undefined): { name: Atom; term: Node }[] {
  const found: { name: Atom; term: Node }[] = [];
  for (const { items } of listsIn(node))
    for (const [i, item] of items.entries()) {
      const name = items[i + 1];
      if (i > 1 && item.type === "keyword" && item.text === ":named" && name?.type === "symbol")
        found.push({ name, term: items[1] as Node });
    }
  return found.sort((a, b) => a.name.start - b.name.start);
}

/** The offsets at which the lines of `text` start. */
export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return starts;
}

export function positionAt(starts: number[], offset: number): Position {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((starts[middle] as number) <= offset) low = middle;
    else high = middle - 1;
  }
  return { line: low, character: offset - (starts[low] as number) };
}

export const rangeOf = (starts: number[], { start, end }: Span): Range => ({
  start: positionAt(starts, start),
  end: positionAt(starts, end),
});

/** The offset of an LSP position in `text`. */
export function offsetOf(text: string, position: Position): number {
  const starts = lineStarts(text);
  const start = starts[position.line];
  if (start === undefined) return text.length;
  return Math.min(start + position.character, starts[position.line + 1] ?? text.length);
}

/** The symbol or keyword at `offset`, the cursor in it or at its end. */
export function wordAt(text: string, offset: number): Atom | undefined {
  const token = tokenize(text).find(
    (t) => t.start <= offset && offset <= t.end && (t.type === "symbol" || t.type === "keyword"),
  );
  if (!token) return undefined;
  const raw = text.slice(token.start, token.end);
  return {
    type: token.type as Atom["type"],
    start: token.start,
    end: token.end,
    text: raw.startsWith("|") ? raw.replace(/^\||\|$/g, "") : raw,
  };
}
