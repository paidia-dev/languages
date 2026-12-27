/**
 * Reading names from text, for hover and completion (./lsp.ts): Agda's
 * reserved words, the name at a position, the names a document uses, and the
 * modules it imports and opens.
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

/** A text without its comments: `{- -}`, from the innermost on, and `--` to the line's end. */
export function withoutComments(text: string): string {
  let code = text;
  for (let before = ""; before !== code; ) {
    before = code;
    code = code.replace(/\{-(?:(?!\{-|-\})[\s\S])*-\}/g, " ");
  }
  return code.replace(/(?:^|\s)--(?:\s.*|$)/gm, "");
}

/** The modules that the `import`s of a code name. */
export const imports = (code: string): string[] =>
  [...code.matchAll(/\bimport\s+([^\s;(){}"@]+)/g)].map(([, name = ""]) => name);

/** Whether a module is one that Agda has built in, by its name. */
export const isBuiltIn = (module: string): boolean => /^Agda\.(?:Builtin|Primitive)\b/.test(module);

/** A module that a document imports or opens. */
export interface Opening {
  /** What the document calls it: `N` after `import M as N`. */
  module: string;
  /** Whether its names are in scope without the module's. */
  open: boolean;
  /** The names in scope, if the document says which; those left out; and those that have another. */
  using?: string[];
  hiding: string[];
  renaming: Map<string, string>;
}

/** The `import`, `open` and `open import` of a document. */
export function openings(text: string): Opening[] {
  const found: Opening[] = [];
  const code = withoutComments(text);
  for (const m of code.matchAll(/(?<![^\s;(])(open\s+import|open|import)\s+([^\s(){};]+)/g)) {
    const opening: Opening = {
      module: m[2] ?? "",
      open: m[1] !== "import",
      hiding: [],
      renaming: new Map(),
    };
    // What follows: `as N`, the lists, `public`, and what the module is applied to on the same line.
    const next =
      /\s+as\s+([^\s(){};]+)|\s*\b(using|hiding|renaming)\s*\(([^()]*)\)|[^\S\n]+[^\s;]+/y;
    next.lastIndex = m.index + m[0].length;
    for (let part = next.exec(code); part; part = next.exec(code)) {
      const [, as, kind, list] = part;
      if (as !== undefined) opening.module = as;
      const names = (list ?? "")
        .split(";")
        .map((name) => name.trim().replace(/^module\s+/, ""))
        .filter((name) => name !== "");
      if (kind === "using") opening.using = names;
      else if (kind === "hiding") opening.hiding = names;
      else if (kind === "renaming")
        for (const name of names) {
          const [from, to] = name.split(/\s+to\s+/);
          if (from !== undefined && to !== undefined)
            opening.renaming.set(from, to.replace(/^infix[lr]?\s+\S+\s+/, ""));
        }
    }
    found.push(opening);
  }
  return found;
}

/** What an opened module's name is called in the document, or undefined if it is not in scope. */
export function nameOpened(opening: Opening, name: string): string | undefined {
  const renamed = opening.renaming.get(name);
  if (renamed !== undefined) return renamed;
  if (opening.using) return opening.using.includes(name) ? name : undefined;
  return opening.hiding.includes(name) ? undefined : name;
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

/**
 * The words of a document that may be in scope and that no list of a module's names holds, each once
 * as `nameAt` gives them: a name with its module's before it, and a pattern synonym. A variable is
 * neither, and to ask Agda for one is dear: it looks for names like it.
 */
export function unlisted(text: string): string[] {
  const code = withoutComments(text);
  const synonyms = [...code.matchAll(/(?:^|\s)pattern\s+([^\s(){};"@]+)/g)].map(
    ([, name = ""]) => name,
  );
  return [
    ...new Set([
      ...nameSpans(code).flatMap(({ name }) => (/[^.]\.[^.]/.test(name) ? [name] : [])),
      ...synonyms.filter((name) => !NOT_A_NAME.test(name)),
    ]),
  ];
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
