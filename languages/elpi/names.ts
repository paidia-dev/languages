/** The names a program declares, for completion. Pure, so that unit tests import it. */
import { code } from "./program.ts";

export interface Name {
  name: string;
  /** The word that declares it (`pred`), `rule` for one that only has rules, or `variable`. */
  kind: string;
  /** Its declaration. */
  detail?: string;
}

/** What Elpi's grammar has words for. */
export const KEYWORDS = [
  "accumulate",
  "as",
  "constraint",
  "data",
  "external",
  "func",
  "is",
  "kind",
  "macro",
  "namespace",
  "pi",
  "pred",
  "rule",
  "shorten",
  "sigma",
  "symb",
  "type",
  "typeabbrev",
];

const SCAN =
  /\b(?:(namespace)[ \t]+([\w.\-']+)[ \t\n]*\{|(pred|func|type|symb|data|kind|typeabbrev|macro)[ \t\n]+)|[{}]/g;
/** The names a declaration starts with: `type a, b nat.` declares two. */
const DECLARED = /^@?[a-z][\w\-'>!?+*/^<=&~#$.]*(?:[ \t\n]*,[ \t\n]*[a-z][\w\-'>!?+*/^<=&~#$.]*)*/;
/** The head of a rule, at the start of a line. */
const HEAD = /^[ \t]*([a-z][\w\-'>!?]*)(?=[^.\n]*(?::-|\.[ \t\r]*$))/gm;

/** The names of a text, each once, as code outside its namespaces writes them. */
export function namesOf(text: string): Name[] {
  const plain = code(text);
  const names = new Map<string, Name>();
  /** The namespaces and the other braces the place is in. */
  const spaces: (string | undefined)[] = [];
  for (const m of plain.matchAll(SCAN)) {
    if (m[0] === "}") spaces.pop();
    else if (m[0] === "{") spaces.push(undefined);
    else if (m[1]) spaces.push(m[2] as string);
    else {
      const from = m.index + m[0].length;
      const rest = plain.slice(from);
      const stop = /\.(?=\s|$)/.exec(rest)?.index ?? rest.length;
      const detail = `${m[3]} ${text
        .slice(from, from + stop)
        .replace(/\s+/g, " ")
        .trim()}`;
      for (const word of DECLARED.exec(rest.slice(0, stop))?.[0].split(",") ?? []) {
        const name = [...spaces.filter((s) => s !== undefined), word.trim()].join(".");
        if (!names.has(name)) names.set(name, { name, kind: m[3] as string, detail });
      }
    }
  }
  const last = new Set([...names.keys()].map((n) => n.replace(/^.*\./, "")));
  for (const [, name] of plain.matchAll(HEAD) as Iterable<[string, string]>)
    if (!last.has(name) && !KEYWORDS.includes(name) && !names.has(name))
      names.set(name, { name, kind: "rule" });
  return [...names.values()];
}

/** The variables of the rule an offset is in. */
export function variablesAt(text: string, offset: number): Name[] {
  const plain = code(text);
  const before = [...plain.slice(0, offset).matchAll(/\.(?=\s)/g)].at(-1);
  const from = before ? before.index + 1 : 0;
  const after = /\.(?=\s|$)/.exec(plain.slice(offset));
  const rule = plain.slice(from, after ? offset + after.index : undefined);
  const at = offset - from;
  const names = [...rule.matchAll(/(?<![\w.\-'])[A-Z][\w']*/g)]
    // Not the word that is being typed.
    .filter((m) => at < m.index || at > m.index + m[0].length)
    .map(([name]) => name);
  return [...new Set(names)].map((name) => ({ name, kind: "variable" }));
}
