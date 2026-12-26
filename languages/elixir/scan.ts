/**
 * What the editor reads from an Elixir text without compiling it: which parts are code, and how many
 * arguments a call or a head has.
 */

const CLOSING: Record<string, string> = { "(": ")", "[": "]", "{": "}", "<": ">" };
const CODE =
  /#.*|(?<![\p{L}\p{N}_])\?(?:\\.|\S)|~([a-z]|[A-Z][A-Z0-9]*)("""|\x27{3}|[/|"'([{<])|"""|\x27{3}|["'{}]/gu;

/**
 * `text` with spaces for the comments and for what its strings and sigils say. Lines, quotes and the
 * code in `#{ }` stay, so offsets are unchanged.
 */
export function code(text: string): string {
  const out = text.split("");
  const hide = (from: number, to: number) => {
    for (let i = from; i < to; i++) if (out[i] !== "\n") out[i] = " ";
  };
  /** The strings and the braces that are open, each with what ends it. */
  const open: { end: string; isText: boolean; expands: boolean }[] = [];
  let at = 0;
  while (at < text.length) {
    const inside = open.at(-1);
    if (inside?.isText) {
      if (text.startsWith(inside.end, at)) {
        at += inside.end.length;
        open.pop();
      } else if (inside.expands && text.startsWith("#{", at)) {
        hide(at, at + 1);
        at += 2;
        open.push({ end: "}", isText: false, expands: false });
      } else {
        const width = text[at] === "\\" ? 2 : 1;
        hide(at, Math.min(at + width, text.length));
        at += width;
      }
      continue;
    }
    CODE.lastIndex = at;
    const found = CODE.exec(text);
    if (!found) break;
    const [said, sigil, mark = said] = found;
    at = found.index + said.length;
    if (said === "{") open.push({ end: "}", isText: false, expands: false });
    else if (said === "}") open.pop();
    else if (said.startsWith("#")) hide(found.index, at);
    else if (said.startsWith("?")) hide(found.index + 1, at);
    else
      open.push({
        end: CLOSING[mark] ?? mark,
        isText: true,
        expands: sigil === undefined || /[a-z]/.test(sigil),
      });
  }
  return out.join("");
}

const TOKEN = /"""|\x27{3}|<<|>>|\\\\|[()[\]{},]|[\p{L}_][\p{L}\p{N}_]*[?!]?:?|\S/gu;

/**
 * How many arguments stand in the parentheses that open at `open` of what `code` gave, and how many of
 * them have a default; nothing if the parentheses do not close.
 */
export function counted(
  clean: string,
  open: number,
): { all: number; defaults: number } | undefined {
  let depth = 0;
  let commas = 0;
  let defaults = 0;
  let isEmpty = true;
  TOKEN.lastIndex = open;
  for (let m = TOKEN.exec(clean); m; m = TOKEN.exec(clean)) {
    const [word] = m;
    // The commas between `fn` and `end`, or `do` and `end`, are not of this call.
    if (/^(?:<<|[([{]|fn|do)$/.test(word)) depth++;
    else if (/^(?:>>|[)\]}]|end)$/.test(word)) depth--;
    if (depth === 0) return { all: isEmpty ? 0 : commas + 1, defaults };
    if (m.index > open) isEmpty = false;
    if (depth === 1 && word === ",") commas++;
    if (depth === 1 && word === "\\\\") defaults++;
  }
  return undefined;
}

/** Where the attribute ends that begins at `start` (`@doc """ … """`, `@spec … :: …`). */
export function attributeEnd(clean: string, start: number): number {
  let depth = 0;
  let heredoc = "";
  for (const { 0: token, index } of clean.slice(start).matchAll(/"""|\x27{3}|[([{\n]|[)\]}]/g)) {
    if (heredoc) {
      if (token === heredoc) heredoc = "";
    } else if (token.length === 3) heredoc = token;
    else if (/[([{]/.test(token)) depth++;
    else if (/[)\]}]/.test(token)) depth--;
    else if (depth <= 0) {
      const goesOn =
        /(?:\||::|,|->)\s*$/.test(clean.slice(start, start + index)) ||
        /^\s*(?:\||::|when\b)/.test(clean.slice(start + index));
      if (!goesOn) return start + index;
    }
  }
  return clean.length;
}
