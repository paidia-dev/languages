/**
 * The values of CSS that no browser takes. The language service checks names and punctuation, and
 * says nothing on `width: 100` or `color: rde`, where a browser drops the declaration without a
 * word. css-tree has the syntax of every property (from mdn/data) and matches a value against it.
 *
 * Its table is a little behind the browsers, so a value is judged only where the table is sure: not
 * with a function whose syntax is young, not with a variable, not a vendor's own.
 */
import { type CssNode, type Declaration, lexer, parse, type Syntax, walk } from "css-tree";
import { bare, startOf } from "./ends.ts";
import { similar } from "./similar.ts";

export interface Finding {
  from: number;
  to: number;
  message: string;
  /** An error or a warning, as LSP counts them; a warning without it. */
  severity?: 1 | 2;
}

const NOT_JUDGED =
  /\b(var|env|attr|if|first-valid|toggle|random|progress|sibling-(index|count)|calc-size|contrast-color|anchor(-size)?|shape|xywh|rect|circle|ellipse|polygon|path|superellipse)\(|\(\s*from\s|(^|[\s,(])-[a-z]+-/i;
/** Functions in which `+` and `-` are signs of a sum. */
const SUMS = /^(calc|min|max|clamp)$/i;
const NUMERIC = new Set(["Number", "Dimension", "Percentage"]);
const UNITS = ["px", "deg", "s"];

const isDeclaration = (node: CssNode): node is Declaration => node.type === "Declaration";

const fits = (property: string, value: string): boolean => {
  const { error } = lexer.matchProperty(property, value);
  return error === null;
};

/** The two numbers that stand side by side in a sum, as in `calc(100% -10px)`. */
function brokenSum(node: CssNode, inSum = false): { from: number; to: number } | undefined {
  const sum = inSum
    ? node.type !== "Function" || SUMS.test(node.name ?? "")
    : SUMS.test(node.name ?? "");
  let last: CssNode | undefined;
  for (const child of node.children ?? []) {
    if (sum && last?.loc && child.loc && NUMERIC.has(last.type) && NUMERIC.has(child.type))
      return { from: last.loc.start.offset, to: child.loc.end.offset };
    const inside = brokenSum(child, sum);
    if (inside) return inside;
    last = child;
  }
  return undefined;
}

/** The words in a syntax, those of the types and properties that it names too. */
function addWords(syntax: Syntax | null | undefined, words: Set<string>, seen: Set<unknown>) {
  if (!syntax || seen.has(syntax)) return;
  seen.add(syntax);
  if (syntax.type === "Keyword" && syntax.name) words.add(syntax.name);
  if (syntax.type === "Type") addWords(lexer.getType(syntax.name ?? "")?.syntax, words, seen);
  if (syntax.type === "Property")
    addWords(lexer.getProperty(syntax.name ?? "")?.syntax, words, seen);
  for (const term of syntax.terms ?? []) addWords(term, words, seen);
  addWords(syntax.term, words, seen);
}

const WORDS = new Map<string, readonly string[]>();
/** The words that a property takes: those of `border` have the styles and the colours among them. */
function wordsOf(property: string): readonly string[] {
  let words = WORDS.get(property);
  if (!words) {
    const found = new Set<string>();
    addWords(lexer.getProperty(property)?.syntax, found, new Set());
    words = [...found, ...lexer.cssWideKeywords].filter((word) => /^[a-z]/i.test(word));
    WORDS.set(property, words);
  }
  return words;
}

/** The nearest word to `part` that `fits`. */
function meantBy(part: string, words: readonly string[], fits: (word: string) => boolean) {
  const left = new Set(words);
  for (let meant = similar(part, left); meant; meant = similar(part, left)) {
    if (fits(meant)) return meant;
    left.delete(meant);
  }
  return undefined;
}

/**
 * The text with `&` for the selector of each rule, all places unchanged. In a rule css-tree takes for a
 * nested one only what begins so, and the rest, up to the next `;`, for a broken declaration.
 */
function withNesting(css: string): string {
  const plain = bare(css);
  let text = "";
  for (const { index } of plain.matchAll(/\{/g)) {
    const from = startOf(plain, index);
    const head = plain.slice(from, index);
    // Nor the value of a property of the reader's own, or a brace among a function's arguments.
    if (head.trim() === "" || /^(?:@|--)|\([^)]*$/.test(head)) continue;
    text += css.slice(text.length, from) + "&".padEnd(head.length);
  }
  return text + css.slice(text.length);
}

/** What is wrong with the values of a stylesheet. */
export function checkValues(css: string): Finding[] {
  const found: Finding[] = [];
  walk(parse(withNesting(css), { positions: true, onParseError: () => {} }), function (node) {
    // Straight in an at-rule stands a descriptor, `src` in `@font-face`, which has a syntax of its own.
    if (!isDeclaration(node) || !this.rule || /^-|[^a-z-]/i.test(node.property)) return;
    const { property, value } = node;
    const place = value.loc;
    if (!place || value.type !== "Value") return;
    const from = place.start.offset;
    const text = css.slice(from, place.end.offset).trimEnd();
    if (text === "") return;
    const sum = brokenSum(value);
    if (sum) {
      found.push({ ...sum, message: "In a sum + and - need a space on both sides." });
      return;
    }
    if (NOT_JUDGED.test(text)) return;
    const { error } = lexer.matchProperty(property, value);
    // Any other error says that css-tree does not know the property.
    if (error?.name !== "SyntaxMatchError") return;
    const at = error.loc ?? place;
    const part = css.slice(at.start.offset, at.end.offset).trim() || text;
    const range = {
      from: at.start.offset,
      to: Math.max(at.start.offset + 1, Math.min(at.end.offset, from + text.length)),
    };
    const ignored = "The browser ignores this declaration";
    const instead = (other: string, to = range.to) =>
      fits(property, css.slice(from, range.from) + other + css.slice(to, from + text.length));
    const [number, gap, unit] =
      /^(-?[\d.]+)(\s+)([a-z]+|%)/i.exec(css.slice(range.from, from + text.length))?.slice(1) ?? [];
    const before = /([\d.]+)\s+$/.exec(css.slice(from, range.from))?.[1];
    if (number && unit && instead(number + unit, range.from + (number + gap + unit).length))
      found.push({
        ...range,
        message: `${ignored}: no space may stand between ${number} and ${unit}.`,
      });
    else if (
      before &&
      /^[a-z%]+$/i.test(part) &&
      fits(property, text.replace(/([\d.])\s+(?=[a-z%])/gi, "$1"))
    )
      found.push({
        ...range,
        message: `${ignored}: no space may stand between ${before} and ${part}.`,
      });
    else {
      const measured = /^-?[\d.]+$/.test(part) && UNITS.find((u) => instead(part + u));
      const meant = meantBy(part, wordsOf(property), (word) => instead(word));
      found.push({
        ...range,
        message: measured
          ? `${ignored}: ${part} needs a unit, such as ${part}${measured}.`
          : `${ignored}: ${property} does not take ${part}${part === text ? "" : " here"}.${meant ? ` Did you mean ${meant}?` : ""}`,
      });
    }
  });
  return found;
}
