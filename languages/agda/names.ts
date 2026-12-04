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
