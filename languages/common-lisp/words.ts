/** What is known of the names ECL defines: words.json, made of its own documentation strings. */

export interface Word {
  /** As a program writes it, in small letters. */
  name: string;
  /** `COMMON-LISP`, or the package a program names before it. */
  package: string;
  /** `function`, `macro`, `special operator`, `generic function`, `variable`, `class`, … */
  kind: string;
  /** Its parameters, `(x &optional y)`. */
  parameters: string | null;
  documentation: string | null;
}

const CALLED = new Set(["function", "macro", "special operator", "generic function"]);

export const isCalled = ({ kind }: Word): boolean => CALLED.has(kind);

/** How a program writes the name. */
export const written = (word: Word): string =>
  word.package === "COMMON-LISP" ? word.name : `${word.package.toLowerCase()}:${word.name}`;

/** `(car x)`: the name with its parameters. */
export const signature = (word: Word): string =>
  word.parameters === null
    ? written(word)
    : `(${`${written(word)} ${word.parameters.replace(/^\(|\)$/g, "")}`.trim()})`;
