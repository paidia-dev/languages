/**
 * Reading the text around the cursor, for hover: the word under it and, if
 * the word is called, the number of arguments of the call.
 */

const WORD = /[\p{L}\p{N}_]/u;
const SYMBOL = /[#$&*+\-./:<=>?@^~\\]/;

/** The line's word at `character`: an atom, a variable or a run of symbol characters. */
export function wordAt(
  line: string,
  character: number,
): { start: number; end: number } | undefined {
  const test = (c: string | undefined, re: RegExp) => c !== undefined && re.test(c);
  for (const re of [WORD, SYMBOL]) {
    // On a word, or just after one.
    let at = character;
    if (!test(line[at], re)) at -= 1;
    if (!test(line[at], re)) continue;
    let start = at;
    let end = at + 1;
    while (start > 0 && test(line[start - 1], re)) start -= 1;
    while (end < line.length && test(line[end], re)) end += 1;
    return { start, end };
  }
  return undefined;
}

/**
 * The number of arguments of the call whose `(` is at `open` in `text`, by
 * counting the top-level commas to the matching `)`; undefined if unbalanced.
 */
export function arity(text: string, open: number): number | undefined {
  let depth = 0;
  let count = 0;
  let sawArgument = false;
  for (let i = open; i < text.length; i++) {
    const c = text[i] as string;
    if (c === "%") {
      while (i < text.length && text[i] !== "\n") i += 1;
    } else if (c === "/" && text[i + 1] === "*") {
      const close = text.indexOf("*/", i + 2);
      if (close < 0) return undefined;
      i = close + 1;
    } else if (c === "'" || c === '"' || c === "`") {
      // 0'c is a character code, not a quote.
      if (c === "'" && /[0-9]/.test(text[i - 1] ?? "") && !/[0-9]/.test(text[i - 2] ?? "")) {
        i += text[i + 1] === "\\" ? 2 : 1;
        sawArgument = true;
        continue;
      }
      i += 1;
      while (i < text.length && text[i] !== c) {
        if (text[i] === "\\") i += 1;
        i += 1;
      }
      sawArgument = true;
    } else if (c === "(" || c === "[" || c === "{") {
      depth += 1;
    } else if (c === ")" || c === "]" || c === "}") {
      depth -= 1;
      if (depth === 0) return sawArgument ? count + 1 : 0;
    } else if (c === "," && depth === 1) {
      count += 1;
    } else if (!/\s/.test(c) && depth >= 1) {
      sawArgument = true;
    }
  }
  return undefined;
}
