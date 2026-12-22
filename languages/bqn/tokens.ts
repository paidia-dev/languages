/**
 * BQN's tokens, as its specification has them (mlochbaum.github.io/BQN/spec/token.html), for what
 * the compiler does not say: where a statement ends, which names it defines, and which `\` are
 * outside a string, a character or a comment. Both workers use it.
 */
export type TokenType =
  | "space"
  | "newline"
  | "comment"
  | "string"
  | "character"
  | "number"
  | "name"
  | "glyph";

export interface Token {
  type: TokenType;
  text: string;
  /** Where it starts, in UTF-16 units. */
  start: number;
}

const TOKEN = new RegExp(
  [
    /(?<newline>\n)/,
    /(?<space>[^\S\n]+)/,
    /(?<comment>#[^\n]*)/,
    // An unclosed string runs to the end of the text, as the compiler reads it.
    /(?<string>"(?:[^"]|"")*(?:"|$))/,
    /(?<character>'[\s\S]'|@)/,
    /(?<number>¯?(?:[0-9π∞])[0-9A-Za-z_¯π∞]*(?:\.[0-9][0-9A-Za-z_¯π∞]*)?)/,
    /(?<name>•?[A-Za-z_][A-Za-z0-9_π∞¯]*|•)/,
    /(?<glyph>[\s\S])/,
  ]
    .map((r) => r.source)
    .join("|"),
  "gu",
);

/** Every token of `text`, in order; together they are the text. */
export function tokens(text: string): Token[] {
  return [...text.matchAll(TOKEN)].map((match) => {
    const [type] = Object.entries(match.groups ?? {}).find(([, t]) => t !== undefined) ?? ["glyph"];
    return { type: type as TokenType, text: match[0], start: match.index };
  });
}

const OPEN = "([{⟨";
const CLOSE = ")]}⟩";
const SEPARATORS = "⋄,";
const ARROWS = "←⇐↩";

/** One statement outside every bracket, with the comments around it left out. */
export interface Statement {
  tokens: Token[];
  /** The names it defines, as written. */
  defines: string[];
  /** It is an assignment, whose value a REPL does not show. */
  assigns: boolean;
}

/** The statements of a program, as a separator outside every bracket parts them. */
export function statements(text: string): Statement[] {
  const found: Statement[] = [];
  let current: Token[] = [];
  let depth = 0;
  const finish = () => {
    if (current.some((t) => t.type !== "space" && t.type !== "newline"))
      found.push(statement(current));
    current = [];
  };
  for (const token of tokens(text)) {
    if (token.type === "comment") continue;
    if (token.type === "glyph" && OPEN.includes(token.text)) depth++;
    if (token.type === "glyph" && CLOSE.includes(token.text)) depth = Math.max(0, depth - 1);
    const separates =
      token.type === "newline" || (token.type === "glyph" && SEPARATORS.includes(token.text));
    if (separates && depth === 0) finish();
    else current.push(token);
  }
  finish();
  return found;
}

/** Where the target at the start of a statement ends: `a`, `a.b‿c`, `⟨a, b⟩`; 0 if it has none. */
function target(list: Token[]): number {
  let depth = 0;
  for (const [i, token] of list.entries()) {
    const { type, text } = token;
    if (type === "glyph" && OPEN.includes(text)) depth++;
    else if (type === "glyph" && CLOSE.includes(text)) depth--;
    else if (depth === 0 && type !== "name" && text !== "." && text !== "‿") return i;
  }
  return list.length;
}

function statement(all: Token[]): Statement {
  const list = all.filter((t) => t.type !== "space" && t.type !== "newline");
  let depth = 0;
  const arrows: number[] = [];
  list.forEach(({ type, text }, i) => {
    if (type !== "glyph") return;
    if (OPEN.includes(text)) depth++;
    else if (CLOSE.includes(text)) depth--;
    else if (depth === 0 && ARROWS.includes(text)) arrows.push(i);
  });
  // Every name left of an arrow: `a‿b←`, `⟨a, b⟩←` and `a←b←` each define two.
  const defines = list
    .slice(0, arrows.at(-1) ?? 0)
    .filter((t) => t.type === "name" && !t.text.startsWith("•"))
    .map((t) => t.text);
  const [arrow] = arrows;
  const end = target(list);
  // `x↩`, and `x+↩` or `x F↩`, which change `x` by a function; but `y+x↩1` is a sum.
  const changes =
    arrow !== undefined &&
    list[arrow]?.text === "↩" &&
    end > 0 &&
    !/^[a-z]/.test(list[arrow - 1]?.text ?? "");
  return { tokens: all, defines, assigns: arrow !== undefined && (arrow === end || changes) };
}

/** The name as the compiler compares names: in lower case, without `_`. */
export const plain = (name: string): string => name.replaceAll("_", "").toLowerCase();
