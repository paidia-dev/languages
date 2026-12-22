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

/** The language that a line opens a Markdown block of, as Rzk reads it: "```rzk", "``` {.rzk". */
const BLOCK = /^```\s*(?:\{\s*\.)?([^\s]*)/;

/** What Rzk reads of a text: of a Markdown document, its blocks of Rzk alone. */
function code(text: string): string {
  if (!text.includes("```rzk\n")) return text;
  let block: string | undefined;
  return text
    .split("\n")
    .map((line) => {
      if (block === undefined) block = BLOCK.exec(line)?.[1];
      else if (line.trimEnd() === "```") block = undefined;
      else if (block === "rzk") return line;
      return "";
    })
    .join("\n");
}

/** Rzk's code of a text without its comments and strings, each line in its place. */
const plain = (text: string) =>
  code(text).replace(/\{-.*?(?:-\}|$)|(?<![^\s()[\]{},;])--[^\n]*|"[^"\n]*"/gs, (gap) =>
    gap.replace(/[^\n]/g, " "),
  );

const COMMAND =
  /#(?:def|data|postulate|assume|variable|section|end|check|compute|set-|unset-)[a-z]*/g;

/** The commands of a text, each with its line, from 0. */
function split(text: string) {
  const read = plain(text);
  let line = 0;
  let from = 0;
  return [...read.matchAll(COMMAND)].map(({ 0: word, index }) => {
    line += read.slice(from, index).split("\n").length - 1;
    from = index;
    return { word, line };
  });
}

/** How many commands the first `lines` lines have. Rzk numbers its steps by them; `#lang` is none. */
export const commands = (text: string, lines = Number.POSITIVE_INFINITY) =>
  split(text).filter(({ line }) => line < lines).length;

/**
 * The lines, from 0, of what the text takes without a proof: its postulates. An assumption is none,
 * as Rzk makes it an argument of the definitions that use it.
 */
export const postulates = (text: string) =>
  split(text).flatMap(({ word, line }) => (word === "#postulate" ? [line] : []));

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
