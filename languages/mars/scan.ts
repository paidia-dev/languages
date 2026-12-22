/**
 * What the editor and the outputs need of a text without assembling it, so that hover,
 * completion and go to definition also work while a line is wrong: the names it defines
 * (labels, `.eqv` names, macros) and the word at a position. RARS and MARS read a text alike.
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
  /** The statement before the word: `li a7,` */
  before: string;
}

const LABEL = /^\s*([._$A-Za-z][\w.$]*)\s*:/;

/** `text` with comments and strings, or with comments alone, as spaces: what stays has its place. */
export function mask(
  text: string,
  what: "comments and strings" | "comments" = "comments and strings",
): string {
  return text.replace(/#[^\n]*|"(?:\\.|[^"\\\n])*(?:"|(?=\n)|$)|'(?:\\.|[^\\\n])'?/g, (part) =>
    what === "comments" && !part.startsWith("#") ? part : " ".repeat(part.length),
  );
}

/** The names a text defines, in its order. */
export function definitions(text: string): Definition[] {
  const sources = mask(text, "comments").split("\n");
  return mask(text)
    .split("\n")
    .flatMap((masked, line) => {
      const label = LABEL.exec(masked)?.[1];
      const [start = "", directive, given] =
        /^\s*\.(eqv|macro)\s+([._$A-Za-z][\w.$]*)/.exec(masked) ?? [];
      const name = label ?? given;
      if (name === undefined) return [];
      return [
        {
          name,
          kind: label ? "label" : directive === "eqv" ? "constant" : "macro",
          line,
          character: label ? masked.search(/\S/) : start.length - name.length,
          source: (sources[line] ?? "").trim(),
        },
      ];
    });
}

/** The word that holds `position` or ends there; undefined in a comment or a string. */
export function wordAt(text: string, { line, character }: Position): Word | undefined {
  const masked = mask(text).split("\n")[line] ?? "";
  // Masked text there is a comment or a string.
  const source = text.split("\n")[line] ?? "";
  if (character > 0 && masked[character - 1] === " " && !/\s/.test(source[character - 1] ?? " "))
    return undefined;
  const left = /[.$%\w]*$/.exec(masked.slice(0, character))?.[0] ?? "";
  const right = /^[.$%\w]*/.exec(masked.slice(character))?.[0] ?? "";
  const from = character - left.length;
  const before = masked.slice(0, from).replace(LABEL, "").trim();
  return {
    text: left + right,
    range: { start: { line, character: from }, end: { line, character: character + right.length } },
    first: before === "",
    before,
  };
}

/** The definition of `name`. */
export const definitionOf = (text: string, name: string): Definition | undefined =>
  definitions(text).find((d) => d.name === name);

/** The statement on a line, without its label and comment; the whole line if it has none. */
export function statementOn(text: string, line: number): { text: string; range: Range } {
  const source = mask(text, "comments").split("\n")[line] ?? "";
  const label = LABEL.exec(source)?.[0].length ?? 0;
  const from = /\S/.test(source.slice(label)) ? label : 0;
  const statement = source.slice(from).trim();
  const start = source.indexOf(statement, from);
  return {
    text: statement,
    range: {
      start: { line, character: start },
      end: { line, character: start + statement.length },
    },
  };
}

/** Whether a text without comments and strings has `name` as a word. */
export const has = (code: string, name: string): boolean =>
  new RegExp(`(?<![\\w.$%])${name.replace(/[$.]/g, "\\$&")}(?![\\w.$])`).test(code);

/**
 * The label that a program starts at: `_start` or `main`, if it is global. Without one, or if the
 * code above `main` names it, and so calls it, a program starts at its first instruction.
 */
export function entry(text: string): "_start" | "main" | "" {
  const lines = mask(text).split("\n");
  const GLOBAL = /^\s*(?:[\w.$]+\s*:)?\s*\.globa?l\b/;
  const line = (name: string) =>
    lines.some((one) => GLOBAL.test(one) && has(one, name))
      ? definitions(text).find((d) => d.kind === "label" && d.name === name)?.line
      : undefined;
  if (line("_start") !== undefined) return "_start";
  const main = line("main");
  if (main === undefined) return "";
  return lines.slice(0, main).some((one) => !GLOBAL.test(one) && has(one, "main")) ? "" : "main";
}
