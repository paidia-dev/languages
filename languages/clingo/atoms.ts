/** The atoms clingo prints, taken apart: `colour(1,"a, b")` is `colour` with two arguments. */

export interface Atom {
  /** `colour/2`; empty for a term that is no atom, which `#show 1+2.` gives. */
  signature: string;
  args: string[];
}

export function readAtom(text: string): Atom {
  const name = /^-?[_']*[a-z][A-Za-z0-9_']*/.exec(text)?.[0];
  if (name === undefined) return { signature: "", args: [text] };
  const rest = text.slice(name.length);
  if (rest === "") return { signature: `${name}/0`, args: [] };
  if (!rest.startsWith("(") || !rest.endsWith(")")) return { signature: "", args: [text] };
  const args: string[] = [];
  let depth = 0;
  let from = 1;
  for (let i = 1; i < rest.length - 1; i++) {
    const c = rest[i];
    if (c === '"') {
      i++;
      while (i < rest.length && rest[i] !== '"') i += rest[i] === "\\" ? 2 : 1;
    } else if (c === "(") depth++;
    else if (c === ")") {
      // `(1,2)` after a name closes only at the end: anything else is no atom.
      if (--depth < 0) return { signature: "", args: [text] };
    } else if (c === "," && depth === 0) {
      args.push(rest.slice(from, i));
      from = i + 1;
    }
  }
  args.push(rest.slice(from, -1));
  return { signature: `${name}/${args.length}`, args };
}

/** Numbers by value and before text, as clingo orders terms; text by its characters. */
export function compareTerms(a: string, b: string): number {
  const number = /^-?\d+$/;
  if (number.test(a) && number.test(b)) return Number(a) - Number(b);
  if (number.test(a)) return -1;
  if (number.test(b)) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}
