/**
 * Reading names from text, for hover and completion (./lsp.ts): Agda's
 * reserved words, the name at a position, the names a document uses.
 */

/** Agda's reserved words (the manual's lexical structure), and `Set`, `Prop` and `Setω` for sorts. */
export const KEYWORDS = [
  "abstract",
  "codata",
  "coinductive",
  "constructor",
  "data",
  "do",
  "eta-equality",
  "field",
  "forall",
  "hiding",
  "import",
  "in",
  "inductive",
  "infix",
  "infixl",
  "infixr",
  "instance",
  "interleaved",
  "let",
  "macro",
  "module",
  "mutual",
  "no-eta-equality",
  "open",
  "overlap",
  "pattern",
  "postulate",
  "primitive",
  "private",
  "public",
  "quote",
  "quoteTerm",
  "record",
  "renaming",
  "rewrite",
  "Set",
  "Prop",
  "syntax",
  "tactic",
  "to",
  "unquote",
  "using",
  "variable",
  "where",
  "with",
];

/** Characters that end a name: Agda reads everything else, mathematical symbols too, as part of one. */
const NAME_BREAK = /[\s(){};"@]/;

/** The name at a position, with the range of characters it covers. */
export function nameAt(line: string, character: number): string {
  let start = character;
  let end = character;
  while (start > 0 && !NAME_BREAK.test(line[start - 1] ?? " ")) start--;
  while (end < line.length && !NAME_BREAK.test(line[end] ?? " ")) end++;
  // A dot ends a sentence in a comment and separates the parts of a qualified name.
  return line.slice(start, end).replace(/^\.+|\.+$/g, "");
}

/** What a type never names: Agda's own symbols, sorts and numerals. */
const NOT_A_NAME = /^(?:[→:=λ\\∀_|?.;]|->|forall|(?:Set|Prop)[₀-₉ω\d]*|\d+)$/u;

/**
 * The names in a text Agda printed (a type), with where each stands (UTF-16 offsets, the end
 * exclusive): what a goal's tags mark. Reserved words, symbols, sorts and numerals are none.
 */
export function nameSpans(text: string): { name: string; from: number; to: number }[] {
  const spans: { name: string; from: number; to: number }[] = [];
  for (const m of text.matchAll(/[^\s(){};"@]+/g)) {
    // Dots around a word are punctuation; inside one they qualify a name.
    const word = m[0].replace(/^\.+/, "");
    const from = m.index + (m[0].length - word.length);
    const name = word.replace(/\.+$/, "");
    if (name === "" || NOT_A_NAME.test(name) || KEYWORDS.includes(name)) continue;
    spans.push({ name, from, to: from + name.length });
  }
  return spans;
}

/** The names a document declares or uses, for completion. */
export function namesIn(text: string): string[] {
  const names = new Set<string>();
  for (const word of text.replace(/--.*$/gm, "").split(/[\s(){};"@]+/)) {
    const name = word.replace(/^\.+|\.+$/g, "");
    if (name !== "" && !/^[\d{}!?:=\\|→∀λ←↦≡≢∷×⊎⊥⊤]+$/u.test(name) && name.length < 40)
      names.add(name);
  }
  return [...names];
}
