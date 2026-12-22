/**
 * The text a compiler reads, clang or Flang (../fortran), and the places in it. The document may
 * start with hidden lines (the page's setup and prelude), and a host may send more text to put before
 * it: each piece is a file of its own to the compiler (`#line`), so that what the compiler and the
 * program say about the reader's code counts its lines as the editor does.
 */
import type { Position, Range } from "@paidia/protocol";

export type LanguageId = "c" | "cpp";

/** What the compiler calls the reader's code. */
export const MAIN: Record<LanguageId, string> = { c: "main.c", cpp: "main.cpp" };
/** The text a host puts before the document. */
export const CONTEXT = "context.h";
/** The names of the pieces: the reader's code, the hidden lines before it, what a host puts first. */
export interface Names {
  main: string;
  hidden: string;
  context: string;
}
const namesOf = (language: LanguageId): Names => ({
  main: MAIN[language],
  hidden: "prelude.h",
  context: CONTEXT,
});

const LINE_BREAK = /\r\n|\r|\n/;

export class Source {
  /** The whole text, for the compiler. */
  readonly text: string;
  readonly #lines: string[];
  /** The pieces that are in the document: the lines where each starts, in it and in `text`. */
  readonly #pieces: { name: string; document: number; text: number }[] = [];

  /** `firstLine` is where the reader's code starts in `document`; `before` comes before it all. */
  constructor(names: LanguageId | Names, document: string, firstLine = 0, before = "") {
    const { main, hidden, context } = typeof names === "string" ? namesOf(names) : names;
    this.#lines = document.split(LINE_BREAK);
    if (firstLine === 0 && before === "") {
      this.text = document;
      this.#pieces.push({ name: main, document: 0, text: 0 });
      return;
    }
    const all: string[] = [];
    const add = (name: string, lines: string[], at?: number) => {
      all.push(`#line 1 "${name}"`);
      if (at !== undefined) this.#pieces.push({ name, document: at, text: all.length });
      all.push(...lines);
    };
    if (before !== "") add(context, before.split(LINE_BREAK));
    if (firstLine > 0) add(hidden, this.#lines.slice(0, firstLine), 0);
    add(main, this.#lines.slice(firstLine), firstLine);
    this.text = all.join("\n");
  }

  /** Whether the file `name` is a part of the document. */
  holds(name: string): boolean {
    return this.#pieces.some((p) => p.name === name);
  }

  #position(line: number, column: number): Position {
    const at = Math.min(line, this.#lines.length - 1);
    const bytes = new TextEncoder().encode(this.#lines[at]).subarray(0, column - 1);
    return { line: at, character: new TextDecoder().decode(bytes).length };
  }

  /**
   * The document's place of a line and column (in bytes, both from 1) of the file `name`;
   * undefined for a file that is not the document's.
   */
  position(name: string, line: number, column: number): Position | undefined {
    const piece = this.#pieces.find((p) => p.name === name);
    return piece && this.#position(piece.document + line - 1, column);
  }

  /** The same for a line of the whole text, as clang counts in some of what it writes. */
  inText(name: string, line: number, column: number): Position | undefined {
    const piece = this.#pieces.find((p) => p.name === name);
    return piece && this.#position(piece.document + line - 1 - piece.text, column);
  }

  /** The line and column clang counts for a place of the document, which is the whole text. */
  place({ line, character }: Position): { line: number; column: number } {
    const before = (this.#lines[line] ?? "").slice(0, character);
    return { line: line + 1, column: new TextEncoder().encode(before).length + 1 };
  }

  line(line: number): string {
    return this.#lines[line] ?? "";
  }

  /** The token at a place: a word, a number, a string, or one character. */
  token(start: Position): Range {
    const rest = this.line(start.line).slice(start.character);
    const token = /^(?:[\p{L}\p{N}_$]+|"(?:\\.|[^"\\])*"|[^\s])/u.exec(rest)?.[0] ?? "";
    return { start, end: { ...start, character: start.character + token.length } };
  }
}

const STEPS = {
  blank: /[ \t]*\r?\n/y,
  line: /[ \t]*\/\/(?:\\\r?\n|[^\n])*\n/y,
  block: /[ \t]*\/\*[\s\S]*?\*\/[ \t]*\r?\n/y,
  directive: /[ \t]*#[ \t]*(\w*)(?:\\\r?\n|\/\*[\s\S]*?\*\/|[^\n])*\n/y,
};

/**
 * The text's head of `#include`s, which the compiler keeps precompiled (./toolchain.ts): the lines
 * before the first one that is no directive, comment or blank, with every `#if` closed; empty if
 * they include nothing. `rest` is the text without them, every place where it was: their lines
 * stay, empty but for `#line`, which counts for the lines after it.
 */
export function splitHead(text: string): { head: string; rest: string } {
  let at = 0;
  let end = 0;
  let blank = "";
  let read = "";
  let open = 0;
  let includes = false;
  for (;;) {
    const found = Object.values(STEPS)
      .map((step) => {
        step.lastIndex = at;
        return step.exec(text);
      })
      .find((match) => match !== null);
    const directive = found?.[1] ?? "";
    if (!found || (directive === "line" && open > 0))
      return includes
        ? { head: text.slice(0, end), rest: blank + text.slice(end) }
        : { head: "", rest: text };
    if (directive === "include") includes = true;
    if (directive.startsWith("if")) open++;
    if (directive === "endif") open--;
    at += found[0].length;
    read += directive === "line" ? found[0] : found[0].replace(/[^\n]+/g, "");
    if (open > 0) continue;
    end = at;
    blank = read;
  }
}
