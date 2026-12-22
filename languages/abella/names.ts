/**
 * Abella's names and words, as its lexer (`src/lexer.mll`) reads them. Pure, so that unit tests
 * import it.
 */

const FIRST = "A-Za-z=`'?$";
const NAME = `[${FIRST}][${FIRST}0-9_\\-/*@+#!~]*`;

/** Comments, strings, and names, one after the other: only a name fills the group. */
const TOKEN = new RegExp(`%[^\\n]*|/\\*|"[^"]*"|(${NAME})|[0-9]+`, "g");

/** The commands at the top level. */
export const COMMANDS = [
  "Axiom",
  "Close",
  "CoDefine",
  "Define",
  "Import",
  "Kind",
  "Module",
  "Query",
  "Quit",
  "Set",
  "Show",
  "Specification",
  "Split",
  "Suspend",
  "Theorem",
  "Type",
] as const;

/** The tactics, and the commands a proof takes. */
export const TACTICS = [
  "abbrev",
  "abort",
  "apply",
  "assert",
  "backchain",
  "case",
  "clear",
  "coinduction",
  "compute",
  "cut",
  "exists",
  "fchain",
  "induction",
  "inst",
  "intros",
  "left",
  "monotone",
  "permute",
  "rename",
  "repeat",
  "right",
  "search",
  "skip",
  "split",
  "split*",
  "try",
  "unabbrev",
  "unfold",
  "witness",
] as const;

/** The words inside a command or a formula. */
export const WORDS = [
  "all",
  "as",
  "by",
  "exists",
  "false",
  "forall",
  "from",
  "keep",
  "nabla",
  "on",
  "to",
  "true",
  "with",
] as const;

const RESERVED: ReadonlySet<string> = new Set([
  ...COMMANDS,
  ...TACTICS,
  ...WORDS,
  "=",
  "=>",
  "Suspend",
  "accum_sig",
  "accumulate",
  "end",
  "kind",
  "module",
  "sig",
  "type",
  "undo",
]);

/** A name in a text: UTF-16 offsets, the end exclusive. */
export interface Named {
  name: string;
  from: number;
  to: number;
}

/** The end of the comment that starts at `from`; comments nest. */
function commentEnd(text: string, from: number): number {
  const mark = /\/\*|\*\//g;
  mark.lastIndex = from;
  let depth = 0;
  for (let m = mark.exec(text); m; m = mark.exec(text)) {
    depth += m[0] === "/*" ? 1 : -1;
    if (depth === 0) return mark.lastIndex;
  }
  return text.length;
}

/** The names of a text, in order, without its words, comments and strings. */
export function namesOf(text: string): Named[] {
  const names: Named[] = [];
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(text); m; m = TOKEN.exec(text)) {
    if (m[0] === "/*") TOKEN.lastIndex = commentEnd(text, m.index);
    else if (m[1] !== undefined && !RESERVED.has(m[1]))
      names.push({ name: m[1], from: m.index, to: TOKEN.lastIndex });
  }
  return names;
}

/** The name an offset is in or right after. */
export const nameAt = (text: string, offset: number): Named | undefined =>
  namesOf(text).find((n) => n.from <= offset && offset <= n.to);

/**
 * The names a formula binds, by `forall`, `exists`, `nabla` or `x\`. One of them may stand for
 * something else than the name outside, so nothing is said of any of them.
 */
export function boundIn(text: string): Set<string> {
  const bound = new Set<string>();
  // `(X : tm)` gives the type: it is no binder, but to say nothing of it does no harm.
  for (const [, names] of text.matchAll(/\b(?:forall|exists|nabla)\b([^,]*),/g))
    for (const { name } of namesOf(names as string)) bound.add(name);
  for (const [, name] of text.matchAll(
    new RegExp(`(${NAME})\\s*(?::[^\\\\,()]*)?\\\\(?![/])`, "g"),
  ))
    bound.add(name as string);
  return bound;
}

/** The first character of `text` from `from` on that Abella's lexer does not take, outside comments. */
export function illegalAt(text: string, from: number): number | undefined {
  const part = /%[^\n]*|\/\*|"[^"]*"|[^ -~\t\r\n]/g;
  part.lastIndex = from;
  for (let m = part.exec(text); m; m = part.exec(text)) {
    if (m[0] === "/*") part.lastIndex = commentEnd(text, m.index);
    else if (!/^[%"]/.test(m[0])) return m.index;
  }
  return undefined;
}
