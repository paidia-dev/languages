/**
 * Reading the text around the cursor, for hover: the word under it, whether it
 * is code and, if the word is called, the number of arguments of the call.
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

/** Where the comment, the quoted text or the character code (`0'c`) ends that starts at `i`, if one does. */
function skip(text: string, i: number): number | undefined {
  const c = text[i] as string;
  const after = (at: number, length: number) => (at < 0 ? text.length : at + length);
  if (c === "%") return after(text.indexOf("\n", i), 0);
  if (c === "/" && text[i + 1] === "*") return after(text.indexOf("*/", i + 2), 2);
  if (!/['"`]/.test(c)) return undefined;
  if (c === "'" && /[0-9]/.test(text[i - 1] ?? "") && !/[0-9]/.test(text[i - 2] ?? ""))
    return i + (text[i + 1] === "\\" ? 3 : 2);
  let end = i + 1;
  while (end < text.length && text[end] !== c) end += text[end] === "\\" ? 2 : 1;
  return end + 1;
}

/** Whether the word from `start` to `end` is code: not in a comment or a text, nor a part of a quoted atom. */
export function isCode(text: string, start: number, end: number): boolean {
  for (let i = 0; i <= start; i++) {
    const after = skip(text, i);
    if (after === undefined) continue;
    if (start < after) return text[i] === "'" && i + 1 === start && end + 1 === after;
    i = after - 1;
  }
  return true;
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
    const after = skip(text, i);
    if (after !== undefined) {
      if (/['"`]/.test(c)) sawArgument = true;
      i = after - 1;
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
