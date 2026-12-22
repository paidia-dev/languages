/**
 * What the editor needs of a text without assembling it, so that hover,
 * completion and go to definition also work while a line is wrong: the names it
 * defines and the word at a position. The syntaxes differ in their comments and
 * in how a name is defined.
 */
import type { Position, Range } from "@paidia/protocol";
import type { Syntax } from "./program.ts";

export interface Definition {
  name: string;
  kind: "label" | "constant" | "macro";
  line: number;
  character: number;
  /** The line it stands on, without its comment. */
  source: string;
}

export interface Word {
  text: string;
  range: Range;
  /** Whether a statement begins here, so an instruction, a directive or a macro is wanted. */
  first: boolean;
  /** The instruction or directive whose operand this is, in small letters. */
  of?: string;
}

const HIDDEN: Record<Syntax, RegExp> = {
  nasm: /;[^\n]*|"[^"\n]*"?|'[^'\n]*'?|`(?:\\.|[^`\\\n])*`?/g,
  // `#` and `//` start a comment; `'a` is a character.
  gnu: /#[^\n]*|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\\n])*(?:"|(?=\n)|$)|'(?:\\.|[^\\\n])'?/g,
};

/** What the characters of a name are, and what one may start with. */
const NAME = "[._$?@A-Za-z][\\w.$?@#~]*";
const GNU_NAME = "[._$A-Za-z][\\w.$]*";

/**
 * `text` with comments and strings, or with comments alone, as spaces: every
 * character that stays has its place.
 */
export function mask(
  text: string,
  syntax: Syntax,
  what: "comments and strings" | "comments" = "comments and strings",
): string {
  return text.replace(HIDDEN[syntax], (part) =>
    what === "comments" && /^["'`]/.test(part) ? part : part.replace(/[^\n]/g, " "),
  );
}

/** Each a definition of one kind: the text before the name, and the name. */
const DEFINES: Record<Syntax, [kind: Definition["kind"], pattern: RegExp][]> = {
  nasm: [
    ["constant", new RegExp(`^(\\s*)(${NAME})(?=:?\\s+equ\\s)`, "i")],
    // A name before data is a label too.
    [
      "label",
      new RegExp(
        `^(\\s*)(${NAME})(?=\\s*:|\\s+(?:times\\s.*?)?(?:d[bwdqtoyz]|res[bwdqtoyz])\\s)`,
        "i",
      ),
    ],
    [
      "constant",
      new RegExp(`^(\\s*%i?x?(?:define|assign|defstr|deftok|strlen)\\s+)(${NAME})`, "i"),
    ],
    ["macro", new RegExp(`^(\\s*%i?r?macro\\s+)(${NAME})`, "i")],
    ["label", new RegExp(`^(\\s*struc\\s+)(${NAME})`, "i")],
  ],
  gnu: [
    ["label", new RegExp(`(^|[\\s;:])(${GNU_NAME})(?=:)`, "g")],
    ["constant", new RegExp(`(^\\s*|;\\s*)(${GNU_NAME})(?=\\s*=)`, "g")],
    ["constant", new RegExp(`((?:^|[;:])\\s*\\.(?:equ|equiv|set)\\s+)(${GNU_NAME})`, "g")],
    ["macro", new RegExp(`((?:^|[;:])\\s*\\.macro\\s+)(${GNU_NAME})`, "g")],
  ],
};

/** The names a text defines, in its order. A local label of NASM has its full name too. */
export function definitions(text: string, syntax: Syntax): Definition[] {
  const found: Definition[] = [];
  const sources = text.split("\n");
  const plain = mask(text, syntax, "comments").split("\n");
  let outer = "";
  mask(text, syntax)
    .split("\n")
    .forEach((masked, line) => {
      const source = sources[line]?.slice(0, plain[line]?.trimEnd().length).trim() ?? "";
      const before = found.length;
      for (const [kind, pattern] of DEFINES[syntax])
        for (const match of pattern.global ? masked.matchAll(pattern) : [masked.match(pattern)]) {
          if (!match || (syntax === "nasm" && found.length > before)) continue;
          const [, space = "", name = ""] = match;
          const character = (match.index ?? 0) + space.length;
          if (syntax === "nasm" && kind === "label") {
            if (!name.startsWith(".")) outer = name;
            else found.push({ name: outer + name, kind, line, character, source });
          }
          found.push({ name, kind, line, character, source });
        }
    });
  return found;
}

const LABELS: Record<Syntax, RegExp> = {
  nasm: new RegExp(`^\\s*(?:${NAME}:)?\\s*(?:times\\s+[\\w$()+*/ -]+\\s+(?=\\S))?`, "i"),
  gnu: /^(?:\s*(?:[._$A-Za-z][\w.$]*|\d+):)*\s*/,
};

/** The words before an instruction that are no instruction themselves. */
const PREFIX = /^(?:rep(?:n?[ez])?|lock|bnd|notrack)\s+/i;

/** The word that holds `position` or ends there; undefined in a comment or a string. */
export function wordAt(
  text: string,
  syntax: Syntax,
  { line, character }: Position,
): Word | undefined {
  const masked = mask(text, syntax).split("\n")[line] ?? "";
  // Masked text there is a comment or a string.
  const source = text.split("\n")[line] ?? "";
  if (character > 0 && masked[character - 1] === " " && !/\s/.test(source[character - 1] ?? " "))
    return undefined;
  const before = /[%.$?@\w]*$/.exec(masked.slice(0, character))?.[0] ?? "";
  const after = /^[.$?@\w]*/.exec(masked.slice(character))?.[0] ?? "";
  const from = character - before.length;
  const begin = syntax === "gnu" ? masked.lastIndexOf(";", from - 1) + 1 : 0;
  const statement = masked.slice(begin, from).replace(LABELS[syntax], "").replace(PREFIX, "");
  const of = /^\S+/.exec(statement)?.[0].toLowerCase();
  return {
    text: before + after,
    range: { start: { line, character: from }, end: { line, character: character + after.length } },
    first: statement === "",
    ...(of === undefined ? {} : { of }),
  };
}

/** The definition of `name` that a word on `line` means. */
export function definitionOf(
  text: string,
  syntax: Syntax,
  name: string,
  line: number,
): Definition | undefined {
  // A number of GNU's local labels says whether it is before or after.
  const all = definitions(text, syntax).filter((d) => d.name === name);
  const before = all.findLast((d) => d.line <= line);
  if (syntax !== "nasm" || !name.startsWith(".")) return before ?? all[0];
  // A local label belongs to the last label that is not local.
  const outer = definitions(text, syntax).filter(
    (d) => d.kind === "label" && !d.name.includes("."),
  );
  const from = outer.findLast((d) => d.line <= line)?.line ?? 0;
  const to = outer.find((d) => d.line > line)?.line ?? Number.POSITIVE_INFINITY;
  return all.find((d) => d.line >= from && d.line < to) ?? before ?? all[0];
}

/** Whether the operands on `line` are in AT&T's order. */
export function isAtt(text: string, syntax: Syntax, line: number): boolean {
  if (syntax === "nasm") return false;
  const before = mask(text, syntax).split("\n").slice(0, line).join("\n");
  return before.lastIndexOf(".intel_syntax") <= before.lastIndexOf(".att_syntax");
}
