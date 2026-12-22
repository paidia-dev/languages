/**
 * The reader's text: where LLVM's places lie in it, and what can be said of it without LLVM, whose
 * reader gives nothing for a text with an error: its names and where each is defined, the pointer
 * types of old, and the passes its `RUN' line asks for.
 */
import type { Position, Range } from "@paidia/protocol";
import type { Place } from "./reader.ts";

/** What the text is called in LLVM's messages and in debug information. */
export const MAIN = "main.ll";

const LINE_BREAK = /\r\n|\r|\n/;

/**
 * The text without its comments and the content of its strings, every place where it was. A name
 * in quotes is no string.
 */
export const mask = (text: string) =>
  text.replace(/;[^\n]*|[%@$!]?"[^"]*"(?::(?!:))?/g, (found) => {
    if (/^[%@$!]|:$/.test(found) && !found.startsWith(";")) return found;
    const blank = found.replace(/[^\r\n]/g, " ");
    return found.startsWith(";") ? blank : `"${blank.slice(1, -1)}"`;
  });

/**
 * The document as LLVM reads it. It may start with hidden lines (the page's setup and prelude),
 * and a host may send more text to put before it: LLVM reads all of it as one module, and a line is
 * named by its number in the reader's code.
 */
export class Source {
  /** The whole text, for LLVM. */
  readonly text: string;
  readonly lines: string[];
  /** How many lines come before the document. */
  readonly before: number;
  /** The document's line where the reader's code starts. */
  readonly firstLine: number;

  constructor(document: string, firstLine = 0, before = "") {
    this.lines = document.split(LINE_BREAK);
    this.firstLine = firstLine;
    const lines = before === "" ? [] : before.split(LINE_BREAK);
    this.before = lines.length;
    this.text = `${[...lines, ...this.lines].join("\n")}\n`;
  }

  line(line: number): string {
    return this.lines[line] ?? "";
  }

  /** The document's place of a line and column of the whole text (from 0, in bytes). */
  at(line: number, column: number): Position | undefined {
    const inDocument = line - this.before;
    if (inDocument < 0) return undefined;
    const at = Math.min(inDocument, this.lines.length - 1);
    const bytes = new TextEncoder().encode(this.line(at)).subarray(0, column);
    return { line: at, character: new TextDecoder().decode(bytes).length };
  }

  /** The same for a range; one that is only a place becomes the word there. */
  range([line, column, endLine, endColumn]: Place): Range | undefined {
    const start = this.at(line, column);
    if (!start) return undefined;
    if (line === endLine && column === endColumn) return this.word(start);
    return { start, end: this.at(endLine, endColumn) ?? start };
  }

  /** The name, number, word or sign at a place. */
  word(start: Position): Range {
    const rest = this.line(start.line).slice(start.character);
    const word = /^(?:[%@!#$^]?(?:"[^"]*"|[-\w$.]+)|\S)/.exec(rest)?.[0] ?? "";
    return { start, end: { ...start, character: start.character + word.length } };
  }

  hidden(line: number): boolean {
    return line - this.before < this.firstLine;
  }
  /** The number the reader's editor gives a line of the whole text (from 0). */
  number(line: number): number {
    return line - this.before - this.firstLine + 1;
  }
  /** Where a message is, as clang writes it: "main.ll:3:5". A hidden line has no number. */
  place(line: number, range?: Range): string {
    if (this.hidden(line)) return "a hidden line";
    const column = range ? `:${range.start.character + 1}` : "";
    return `${MAIN}:${this.number(line)}${column}`;
  }
  /** A line of the whole text as an instruction: without its indentation and comment. */
  code(line: number): string {
    const text = this.line(line - this.before);
    return text.slice(0, mask(text).trimEnd().length).trim();
  }
  /** A whole line of the document. */
  whole(line: number): Range {
    const text = this.line(line);
    const character = text.length - text.trimStart().length;
    return { start: { line, character }, end: { line, character: text.trimEnd().length } };
  }

  // What the listings of the C package ask (../cc/listing.ts).
  holds(name: string): boolean {
    return name === MAIN;
  }
  position(name: string, line: number, column: number): Position | undefined {
    return this.holds(name) ? this.at(line - 1, column - 1) : undefined;
  }
}

/* ------------------------------------------------------------------------------------- names */

export interface Definition {
  /** As the text has it: "%x", "@main", "%pair", "#0", "!2"; a block "%loop" too. */
  name: string;
  kind: "function" | "global" | "type" | "argument" | "value" | "block" | "attributes" | "metadata";
  range: Range;
  /** The line without its indentation and comment. */
  text: string;
  /** The lines of the function a local name belongs to. */
  within?: [first: number, last: number];
}

const NAME = String.raw`(?:"[^"]*"|[-\w$.]+)`;

/** The names the text defines, those of a function with its lines. */
export function definitions(text: string): Definition[] {
  const lines = text.split(LINE_BREAK);
  const masked = mask(text).split(LINE_BREAK);
  const found: Definition[] = [];
  let within: [number, number] | undefined;
  const add = (
    kind: Definition["kind"],
    name: string,
    line: number,
    character: number,
    of = name,
  ) =>
    found.push({
      name,
      kind,
      range: { start: { line, character }, end: { line, character: character + of.length } },
      text: (lines[line] ?? "").slice(0, (masked[line] ?? "").trimEnd().length).trim(),
      ...(within && /argument|value|block/.test(kind) ? { within } : {}),
    });
  for (const [line, code] of masked.entries()) {
    const head = new RegExp(String.raw`^\s*(?:define|declare)\b.*?(@${NAME})\s*\(`).exec(code);
    if (head) {
      const name = head[1] as string;
      const open = head[0].length;
      add("function", name, line, open - (/\s*\($/.exec(head[0])?.[0].length ?? 1) - name.length);
      if (!/^\s*define\b/.test(code)) continue;
      const end = masked.findIndex((l, i) => i >= line && /^\s*\}/.test(l));
      within = [line, end < 0 ? masked.length - 1 : end];
      // The parameters: a name is the last word of each. They may go on in the next lines.
      let depth = 1;
      for (let at = line; at < masked.length && depth > 0; at++) {
        const rest = masked[at] as string;
        for (let i = at === line ? open : 0; i < rest.length && depth > 0; i++) {
          if (rest[i] === "(") depth++;
          else if (rest[i] === ")") depth--;
          else if (rest[i] === "%" && depth === 1) {
            const name = new RegExp(`%${NAME}`, "y");
            name.lastIndex = i;
            const word = name.exec(rest)?.[0] ?? "%";
            if (/^\s*(?:,|\)|$)/.test(rest.slice(i + word.length))) add("argument", word, at, i);
            i += word.length - 1;
          }
        }
      }
      continue;
    }
    if (within && line > within[1]) within = undefined;
    const label = new RegExp(`^\\s*(${NAME}):`).exec(code)?.[1];
    if (within && label !== undefined) {
      add("block", `%${label}`, line, code.indexOf(label), label);
      continue;
    }
    const defined = new RegExp(
      String.raw`^\s*(attributes\s+)?([%@!#]${NAME})\s*=\s*(type\b)?`,
    ).exec(code);
    if (!defined) continue;
    const [, , name = "", type] = defined;
    const kinds = { "@": "global", "!": "metadata", "#": "attributes" } as const;
    const sign = name[0] as keyof typeof kinds | "%";
    add(sign === "%" ? (type ? "type" : "value") : kinds[sign], name, line, code.indexOf(name));
  }
  return found;
}

/** The definitions a line sees: those of the module and of its own function. */
export const visible = (all: Definition[], line: number) =>
  all.filter(({ within }) => !within || (within[0] <= line && line <= within[1]));

export interface Word {
  /** As `Definition' names it: a block's label is "%loop" too. */
  name: string;
  range: Range;
  /** What comes before it on its line. */
  before: string;
}

/** The names and words of a line without its comments and strings. */
function* wordsOf(code: string, line: number): Generator<Word> {
  const words = new RegExp(`[%@!#$]?${NAME}:?|[%@!#$]`, "g");
  for (const { index, 0: word } of code.matchAll(words)) {
    const before = code.slice(0, index);
    const label = word.endsWith(":") && before.trim() === "";
    if (word.startsWith('"') && !label) continue;
    const bare = word.replace(/:$/, "");
    yield {
      name: label ? `%${bare}` : bare,
      range: {
        start: { line, character: index },
        end: { line, character: index + bare.length },
      },
      before,
    };
  }
}

/** The name or word around a place, unless it is in a comment or a string. */
export function wordAt(text: string, { line, character }: Position): Word | undefined {
  for (const word of wordsOf(mask(text).split(LINE_BREAK)[line] ?? "", line))
    if (word.range.start.character <= character && character <= word.range.end.character)
      return word;
  return undefined;
}

/** Every place of a name: of a local one, in its function. */
export function usesOf(text: string, { name, within }: Definition): Range[] {
  const lines = mask(text).split(LINE_BREAK);
  const [first, last] = within ?? [0, lines.length - 1];
  return lines
    .slice(first, last + 1)
    .flatMap((code, i) => [...wordsOf(code, first + i)])
    .filter((word) => word.name === name)
    .map(({ range }) => range);
}

/** Whether a place is in a comment or in a string. */
export function isCode(text: string, { line, character }: Position): boolean {
  const code = (text.split(LINE_BREAK)[line] ?? "").slice(0, character);
  return !/^(?:[^";]|"[^"]*")*(?:;|"[^"]*$)/.test(code);
}

/* ------------------------------------------------------------------------- pointers with types */

export interface OldPointer {
  range: Range;
  /** The type as it is written, "i32*", and what to write now. */
  old: string;
  now: string;
  /** The type of the function in an old call, where LLVM would take `ptr` for the result's type. */
  call: boolean;
}

/** Where the type that ends before `end` starts in `code`; -1 if there is none. */
function typeStart(code: string, end: number): number {
  const at = code.slice(0, end).trimEnd().length;
  const last = code[at - 1];
  const open = { ")": "(", "]": "[", "}": "{", ">": "<" }[last ?? ""];
  if (!open) {
    const word = /(?:%"[^"]*"|%?[-\w$.]+|\*)$/.exec(code.slice(0, at))?.[0];
    if (!word) return -1;
    // One star of several: the type is before it.
    return word === "*" ? typeStart(code, at - 1) : at - word.length;
  }
  let depth = 0;
  let from = at - 1;
  for (; from >= 0; from--) {
    if (code[from] === last) depth++;
    else if (code[from] === open && --depth === 0) break;
  }
  if (from < 0) return -1;
  if (last !== ")") return last === "}" && code[from - 1] === "<" ? from - 1 : from;
  // A function's parameters, or `addrspace(1)': the type goes on before them.
  const before = code.slice(0, from);
  return typeStart(code, before.length - (/\s*addrspace\s*$/.exec(before)?.[0].length ?? 0));
}

/** What names the type behind its pointer beside it now: `load i32, ptr %p' for `load i32* %p'. */
const WITH_TYPE = /\b(?:load(?:\s+(?:atomic|volatile))*|getelementptr(?:\s+\w+)*?\s*\(?)\s*$/;

/** The pointer types with the type they point to, which LLVM still reads and nobody writes now. */
export function oldPointers(text: string): OldPointer[] {
  const lines = text.split(LINE_BREAK);
  const found: OldPointer[] = [];
  for (const [line, code] of mask(text).split(LINE_BREAK).entries()) {
    const inLine: (OldPointer & { from: number; to: number })[] = [];
    for (const { index, 0: stars } of code.matchAll(/\*(?:\s*\*)*/g)) {
      const from = typeStart(code, index);
      if (from < 0) continue;
      const to = index + stars.length;
      const type = code.slice(from, index);
      const space = /addrspace\s*\(\s*(\d+)\s*\)\s*$/.exec(type)?.[1];
      const call =
        type.trimEnd().endsWith(")") &&
        !space &&
        new RegExp(`^\\s*[@%]${NAME}\\s*\\(`).test(code.slice(to));
      const alone = space ? `ptr addrspace(${space})` : "ptr";
      const typed = WITH_TYPE.test(code.slice(0, from)) && /^\s*[@%]/.test(code.slice(to));
      const behind = () => (stars.length > 1 ? "ptr" : modern(type.trimEnd()));
      inLine.push({
        range: { start: { line, character: from }, end: { line, character: to } },
        old: (lines[line] ?? "").slice(from, to),
        now: call ? modern(type.trimEnd()) : typed ? `${behind()}, ${alone}` : alone,
        call,
        from,
        to,
      });
    }
    // Only the outermost of types in one another: it goes with all that is in it.
    for (const { from, to, ...pointer } of inLine)
      if (!inLine.some((o) => o.from <= from && to <= o.to && o.to - o.from > to - from))
        found.push(pointer);
  }
  return found;
}

/** A piece of code with `ptr` for every old pointer type. */
function modern(code: string): string {
  let now = code;
  for (const { range, now: type } of oldPointers(code).reverse())
    now = now.slice(0, range.start.character) + type + now.slice(range.end.character);
  return now;
}

/* ------------------------------------------------------------------------------------- passes */

/** What a text asks LLVM's `opt` for. */
export interface OptCommand {
  /** Its option `-passes`. */
  passes?: string;
  /** Its other options, as they are written, but for those on where the result goes. */
  others: string[];
}

/** The command of a `RUN` line, as LLVM's own tests have them: `; RUN: opt -passes=… -S %s`. */
export function optCommand(text: string): OptCommand | undefined {
  const commands: string[] = [];
  let open = false;
  for (const [, words = ""] of text.matchAll(/^\s*;+\s*RUN:(.*)$/gm)) {
    const [, part = "", more] = /^(.*?)\s*(\\)?\s*$/.exec(words) ?? [];
    if (open) commands.push(`${commands.pop()} ${part}`);
    else commands.push(part);
    open = more !== undefined;
  }
  const all = commands.map(optOf).filter((command) => command !== undefined);
  return all.find(({ passes }) => passes !== undefined) ?? all[0];
}

function optOf(command: string): OptCommand | undefined {
  const words = command.match(/(?:'[^']*'|"[^"]*"|[^\s'"|;&<>])+|[|;&<>]+/g) ?? [];
  const start = words.findIndex((word) => /(?:^|\/)opt$/.test(word));
  if (start < 0) return undefined;
  const plain = (word: string) => word.replace(/'([^']*)'|"([^"]*)"/g, "$1$2");
  const found: OptCommand = { others: [] };
  for (let i = start + 1; i < words.length; i++) {
    const word = words[i] as string;
    if (/^[|;&]/.test(word)) break;
    const passes = /^--?p(?:asses)?(?:=(.*))?$/.exec(word);
    if (passes) found.passes = plain(passes[1] ?? words[++i] ?? "");
    else if (/^--?o$/.test(word)) i++;
    else if (/^-./.test(word) && !/^--?(?:S|disable-output)$/.test(word)) found.others.push(word);
  }
  return found;
}
