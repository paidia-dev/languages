/** The words of Gforth, as the package ships them (`words.json`, table.ts). */
export interface Words {
  /** The words with a text. */
  words: Word[];
  /** Every other name Gforth's image has, most of them its own parts. */
  others: string[];
}

export interface Word {
  name: string;
  /** `before -- after`, with the return stack (`R:`) or the floats (`F:`) in a second part. */
  effect: string;
  /** One line on what it does, in Markdown; "" where its effect says it all. */
  summary: string;
  /** Its page in the Forth standard; none for a word whose text is Gforth's. */
  url?: string;
}

/** The words as the scan asks for them. Capitals do not count in Gforth: here all are. */
export interface Known {
  builtin: ReadonlySet<string>;
  /** Of these, the ones that read a name after them: their effect has it in quotes. */
  naming: ReadonlySet<string>;
}

export const known = ({ words, others }: Words): Known => ({
  builtin: new Set([...words.map((w) => w.name), ...others].map((name) => name.toUpperCase())),
  naming: new Set(
    words.filter((w) => /"[^"]+"|<spaces>/.test(w.effect)).map((w) => w.name.toUpperCase()),
  ),
});

/** A word with its effect, as a Forth program notes it: `F< ( -- flag ) ( F: r1 r2 -- )`. */
export function signature({ name, effect }: Word): string {
  const second = effect.search(/\( [RF]: /);
  if (second < 0) return `${name} ( ${effect} )`;
  const first = effect.slice(0, second).trim();
  return [name, ...(first ? [`( ${first} )`] : []), effect.slice(second)].join(" ");
}
