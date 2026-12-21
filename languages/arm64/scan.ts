/**
 * What the editor needs of a text without assembling it, so that hover,
 * completion and go to definition also work while a line is wrong: the names it
 * defines (labels, constants, macros) and the word at a position.
 */
import type { Position, Range } from "@paidia/protocol";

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

const LABELS = /^(?:\s*(?:[._$A-Za-z][._$A-Za-z0-9]*|\d):)*\s*/;

/**
 * `text` with comments and strings, or with comments alone, as spaces: every
 * character that stays has its place. A `#` starts a comment only at the start of
 * a line.
 */
export function mask(
  text: string,
  what: "comments and strings" | "comments" = "comments and strings",
): string {
  return text.replace(
    /(?<=^|\n)[ \t]*#[^\n]*|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\\n])*(?:"|(?=\n)|$)|'(?:\\.|[^\\\n])'?/g,
    (part) => (what === "comments" && /^["']/.test(part) ? part : part.replace(/[^\n]/g, " ")),
  );
}

/** The names a text defines, in its order. */
export function definitions(text: string): Definition[] {
  const found: Definition[] = [];
  const sources = text.split("\n");
  mask(text)
    .split("\n")
    .forEach((masked, line) => {
      const source = (sources[line] ?? "").replace(/\s*\/\/.*$/, "").trim();
      const add = (name: string, kind: Definition["kind"], character: number) =>
        found.push({ name, kind, line, character, source });
      for (const label of masked.matchAll(/(?<![\w.$\\])([._$A-Za-z][._$A-Za-z0-9]*):/g))
        add(label[1] ?? "", "label", label.index);
      for (const set of masked.matchAll(/(?<=^|[;:])(\s*)([_$A-Za-z][._$A-Za-z0-9]*)\s*=/g))
        add(set[2] ?? "", "constant", set.index + (set[1] ?? "").length);
      for (const set of masked.matchAll(
        /(?<=^|[;:])(\s*\.(?:equ|equiv|set)\s+)([._$A-Za-z][._$A-Za-z0-9]*)/g,
      ))
        add(set[2] ?? "", "constant", set.index + (set[1] ?? "").length);
      for (const macro of masked.matchAll(
        /(?<=^|[;:])(\s*\.macro\s+)([._$A-Za-z][._$A-Za-z0-9]*)/g,
      ))
        add(macro[2] ?? "", "macro", macro.index + (macro[1] ?? "").length);
    });
  return found;
}

/** The word that holds `position` or ends there; undefined in a comment or a string. */
export function wordAt(text: string, { line, character }: Position): Word | undefined {
  const masked = mask(text).split("\n")[line] ?? "";
  // Masked text there is a comment or a string.
  const source = text.split("\n")[line] ?? "";
  if (character > 0 && masked[character - 1] === " " && !/\s/.test(source[character - 1] ?? " "))
    return undefined;
  const before = /[.$\w]*$/.exec(masked.slice(0, character))?.[0] ?? "";
  const after = /^[.$\w]*/.exec(masked.slice(character))?.[0] ?? "";
  const from = character - before.length;
  const statement = masked.slice(masked.lastIndexOf(";", from - 1) + 1, from).replace(LABELS, "");
  const of = /^\S+/.exec(statement)?.[0].toLowerCase();
  return {
    text: before + after,
    range: { start: { line, character: from }, end: { line, character: character + after.length } },
    first: statement === "",
    ...(of === undefined ? {} : { of }),
  };
}

/** The definition of `name` that a word on `line` means. */
export function definitionOf(text: string, name: string, line: number): Definition | undefined {
  const all = definitions(text).filter((d) => d.name === name);
  // A constant can be set again; a label is defined once, before or after.
  return all.findLast((d) => d.line <= line) ?? all[0];
}
