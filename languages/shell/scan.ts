/**
 * What the editor needs to know of a script without running it: the word at a place, and the
 * functions and variables the script defines. A scan by line, not a parser: a definition inside
 * a here-document counts too, which costs a completion and nothing else.
 */

export interface Word {
  text: string;
  /** Offsets in the line. */
  start: number;
  end: number;
  /** Whether it is a parameter: `$x`, `${x…}`. */
  parameter: boolean;
}

const NAME = /[\w.:+@%/~[\]-]/;

/** The word of `line` at `character`, a command's name or a parameter's. */
export function wordAt(line: string, character: number): Word | undefined {
  // `$?`, `${#array[@]}`, `$name`: the parameter whose text holds the place.
  for (const m of line.matchAll(/\$(?:\{[#!]?)?([A-Za-z_]\w*|\d+|[@*#?$!-])/g)) {
    const end = m.index + m[0].length;
    if (m.index <= character && character <= end && m[1] !== undefined)
      return { text: m[1], start: end - m[1].length, end, parameter: true };
  }
  let start = character;
  let end = character;
  while (start > 0 && NAME.test(line[start - 1] ?? "")) start--;
  while (end < line.length && NAME.test(line[end] ?? "")) end++;
  if (start === end) return undefined;
  return { text: line.slice(start, end), start, end, parameter: false };
}

export interface Definition {
  name: string;
  kind: "function" | "variable";
  /** From 0. */
  line: number;
}

const FUNCTION =
  /^\s*(?:function\s+([\w.:+@%/-]+)\s*(?:\(\s*\))?\s*(?:\{|\(|$)|([\w.:+@%/-]+)\s*\(\s*\))/;
const ASSIGNED = /(?:^|[\s;&|(])([A-Za-z_]\w*)(?:\[[^\]]*\])?\+?=/g;
const LOOP = /(?:^|[\s;&|])(?:for|select)\s+([A-Za-z_]\w*)\b/g;
const READ = /(?:^|[\s;&|])(?:read|mapfile|readarray|getopts)\s+([^;|&<>]*)/g;

/** The functions and variables `text` defines, each at its first definition. */
export function definitions(text: string): Definition[] {
  const found = new Map<string, Definition>();
  const add = (name: string, kind: Definition["kind"], line: number) => {
    const key = `${kind} ${name}`;
    if (!found.has(key)) found.set(key, { name, kind, line });
  };
  text.split("\n").forEach((raw, line) => {
    const code = raw.replace(/(^|\s)#.*$/, "$1");
    const f = FUNCTION.exec(code);
    const name = f?.[1] ?? f?.[2];
    if (name !== undefined) add(name, "function", line);
    for (const m of code.matchAll(ASSIGNED)) if (m[1]) add(m[1], "variable", line);
    for (const m of code.matchAll(LOOP)) if (m[1]) add(m[1], "variable", line);
    for (const m of code.matchAll(READ))
      for (const word of (m[1] ?? "").split(/\s+/))
        if (/^[A-Za-z_]\w*$/.test(word)) add(word, "variable", line);
  });
  return [...found.values()];
}

/** Assignments in front of a command: `IFS=, read`. */
const PREFIX = /(?<![^\s;&|(])[A-Za-z_]\w*\+?=(?:"[^"]*"|'[^']*'|[^\s;&|()<>"'])*\s+$/;
/** What a command's name comes after: a separator, a keyword or a `case` pattern. */
const BEFORE =
  /(?:^|[;&|({!`]|\b(?:do|then|else|elif|if|while|until|time|sudo|xargs|exec|command)|(?:^|\sin|;;)\s*\(?[^()]*\))\s*$/;

/** Whether a word that starts at `start` of `line` is a command's name, not an argument. */
export function isCommand(line: string, start: number): boolean {
  let before = line.slice(0, start);
  while (PREFIX.test(before)) before = before.replace(PREFIX, "");
  return BEFORE.test(before);
}

/**
 * The function or variable of the script that the word at a place names. A function is one where a
 * command stands, or where it is defined: not as an argument, or in a text.
 */
export function definedAt(text: string, line: number, character: number): Definition | undefined {
  const row = text.split("\n")[line] ?? "";
  const word = wordAt(row, character);
  if (!word) return undefined;
  const kind = word.parameter ? "variable" : "function";
  const found = definitions(text).find((d) => d.kind === kind && d.name === word.text);
  const isUse = kind === "variable" || found?.line === line || isCommand(row, word.start);
  return isUse ? found : undefined;
}
