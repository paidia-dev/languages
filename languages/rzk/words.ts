/** What completion offers beside the definitions that Rzk's server knows. */

/** Rzk's commands (its docs, reference/commands) and words, and a line about each. */
const WORDS: [label: string, detail: string][] = [
  ["#lang rzk-1", "the language, on the first line"],
  ["#define", "a definition"],
  ["#def", "a definition"],
  ["#postulate", "a name with a type and no proof"],
  ["#data", "an inductive type"],
  ["#assume", "a variable of the section"],
  ["#variable", "a variable of the section"],
  ["#variables", "variables of the section"],
  ["#section", "a section"],
  ["#end", "the end of a section"],
  ["#check", "checks that a term has a type"],
  ["#compute", "the weak head normal form of a term"],
  ["#compute-nf", "the normal form of a term"],
  ["#compute-whnf", "the weak head normal form of a term"],
  ["#set-option", "sets an option"],
  ["#unset-option", "unsets an option"],
  ["CUBE", "the universe of cubes"],
  ["TOPE", "the universe of topes"],
  ["U", "the universe of types"],
  ["Unit", "the unit type"],
  ["unit", "the element of Unit"],
  ["refl", "a path from a term to itself"],
  ["idJ", "path induction"],
  ["first", "the first component of a pair"],
  ["second", "the second component of a pair"],
  ["recBOT", "from a tope that never holds"],
  ["recOR", "by cases on topes"],
  ["TOP", "the tope that holds"],
  ["BOT", "the tope that never holds"],
  ["match", "by cases on a value of an inductive type"],
  ["uses", "the assumptions that a definition uses"],
];

const KEYWORD = 14;
const VARIABLE = 6;

/** What an identifier may hold (the framework's grammar of Rzk: Syntax.cf). */
const NAME = /[^\s\-?!.\\;,#"[\]()}{><|][^\s\\;,#"[\]()}{><|]*/gu;

/** A text without its comments and strings. */
const plain = (text: string) =>
  text.replace(/\{-.*?(?:-\}|$)|(?<![^\s()[\]{},;])--[^\n]*|"[^"\n]*"/gs, " ");

/** How many commands a text has. Rzk numbers its steps by them; `#lang` is none. */
export const commands = (text: string) =>
  [
    ...plain(text).matchAll(
      /#(?:def|data|postulate|assume|variable|section|end|check|compute|set-|unset-)/g,
    ),
  ].length;

/** The names a text uses, for the ones that are bound in a term. */
export function names(text: string): string[] {
  const found = new Set<string>();
  for (const [name] of plain(text)
    // Commands and holes.
    .replace(/^#lang .*$/m, " ")
    .replace(/[#?][^\s()]*/g, " ")
    .matchAll(NAME))
    if (/^[\p{L}\p{N}]/u.test(name) && !/^[\d₀-₉_]+$/.test(name)) found.add(name);
  return [...found];
}

/** Rzk's definitions, then the other names of the text, and Rzk's own words. */
export function completions(known: Record<string, unknown>[], text: string) {
  const seen = new Set(known.map((item) => item["label"]));
  const words = WORDS.map(([label, detail]) => ({ label, detail, kind: KEYWORD }));
  for (const { label } of words) seen.add(label);
  return [
    ...known,
    ...names(text)
      .filter((label) => !seen.has(label))
      .map((label) => ({ label, kind: VARIABLE })),
    ...words,
  ];
}
