/**
 * What Gforth's source says of its words, read as its own manual is made
 * (`doc/makedoc.fs`): a line with the name, the effect on the stack and the
 * word set, then the text in Texinfo.
 *
 *     : accept ( c-addr +n1 -- +n2 ) \ core
 *         \G Get a string of up to @var{n1} characters from the user input ...
 *
 *     2@	( a_addr -- w1 w2 )		core	two_fetch
 *     ""@i{w2} is the content of the cell stored at @i{a-addr}, ...""
 */
import type { Word } from "./word.ts";

const FORTH = /(\S+)\s+(?:\(\s(.*?)\s*\)|\{:?\s(.*?)\s*:?\})\s+\\ ([a-z][a-z-]*)(?:\s+\S+)?\s*$/;
const TEXT = /^\s*\\[Gg](?:\s|$)/;
const PRIMITIVE =
  /^(\S+)[ \t]+\(([^)\n]*)\)[ \t]+([a-z][a-z-]*)(?:[ \t]+\S+)?[ \t]*\n(?:""((?:[^"]|"(?!"))*)"")?/gm;
/** The word sets for Gforth's own use, and what it keeps for old programs. */
const INNER = /internal|obsolete|^new$/;

/** The words a file of Forth documents. */
export function forthDocs(source: string): Word[] {
  const lines = source.split("\n");
  return lines.flatMap((line, i) => {
    const [, name, effect, locals, set] = FORTH.exec(line) ?? [];
    if (!name || !set || INNER.test(set)) return [];
    let end = i + 1;
    while (TEXT.test(lines[end] ?? "")) end++;
    const text = lines.slice(i + 1, end).map((l) => l.replace(TEXT, ""));
    return [{ name, effect: effect ?? locals ?? "", summary: summaryOf(text.join(" ")) }];
  });
}

/** The words `prim` documents, which the engine has in C. */
export function primitiveDocs(source: string): Word[] {
  return [...source.matchAll(PRIMITIVE)].flatMap(([, name = "", effect = "", set = "", text]) =>
    INNER.test(set) ? [] : [{ name, effect: effect.trim(), summary: summaryOf(text ?? "") }],
  );
}

const SYMBOLS: Record<string, string> = { dots: "...", minus: "-", equiv: "=", result: "->" };

/** The first sentence of a text in Texinfo, as Markdown. */
export function summaryOf(texinfo: string): string {
  const text = texinfo
    .replace(/\s*\(?(?:see )?@p?x?ref\{[^}]*\}\)?/g, "")
    .replace(/@(dots|minus|equiv|result)\{\}/g, (_, name: string) => SYMBOLS[name] ?? "")
    .replace(/@\*/g, " ")
    .replace(/@([@{}])/g, (_, c: string) => ({ "@": "\uE000", "{": "\uE001" })[c] ?? "\uE002")
    .replace(/@[a-z]+\{([^{}]*)\}/g, "`$1`")
    .replace(/@[a-z]+\{([^{}]*)\}/g, (_, inner: string) => inner)
    .replace(/[\uE000-\uE002]/g, (c) => "@{}"[c.charCodeAt(0) - 0xe000] ?? "")
    .replace(/\s+/g, " ")
    .trim();
  const sentence = /^.*?[^.\s]{2}[.:](?= [A-Z`(])/.exec(text)?.[0] ?? text;
  return sentence.replace(/:$/, ".");
}
