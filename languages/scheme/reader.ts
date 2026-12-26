/**
 * A reader for R7RS source text that keeps positions: the top-level forms with
 * the span of every datum in them, and the read errors (an unclosed or stray
 * parenthesis, an unterminated string or comment, a bad `#` syntax) with the
 * span to underline. It decides what the editor underlines and which text the
 * interpreter is given for each form; the interpreter's own reader reads what
 * this one accepted, so this reader is as lenient as Chibi's: it knows the
 * syntax, not what a datum means. Offsets count UTF-16 code units, as the
 * protocol does.
 */
import { offsetAt, type Position, positionAt, type Range } from "@paidia/protocol";

export interface Span {
  start: number;
  end: number;
}

export type Datum = Atom | Str | List | Quoted;

/** A symbol, number, boolean, character, label or directive: anything that is not a string or a list. */
export interface Atom extends Span {
  type: "atom";
  text: string;
}

export interface Str extends Span {
  type: "string";
}

/** A list, a vector (`#(`) or a bytevector (`#u8(`). */
export interface List extends Span {
  type: "list";
  /** `(`, `#(` or `#u8(`. */
  open: string;
  items: Datum[];
  /** False when the text ended before its closing parenthesis. */
  closed: boolean;
}

/** A datum after a quote, quasiquote, unquote or unquote-splicing mark, or a datum label (`#0=`). */
export interface Quoted extends Span {
  type: "quoted";
  mark: "'" | "`" | "," | ",@" | "#=";
  datum: Datum | undefined;
}

export interface ReadError extends Span {
  message: string;
}

export interface Read {
  /** The top-level forms, in order. A form that is not `closed` ends at the end of the text. */
  forms: Datum[];
  errors: ReadError[];
}

const isSpace = (c: string) =>
  c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f" || c === "\v";
/**
 * What ends a symbol or a number (Chibi's separators). Square brackets end one
 * but are not parentheses: Chibi reads `[a` and `]` as symbols.
 */
const isDelimiter = (c: string) =>
  isSpace(c) ||
  c === "(" ||
  c === ")" ||
  c === "[" ||
  c === "]" ||
  c === '"' ||
  c === ";" ||
  c === "'" ||
  c === "," ||
  c === "{" ||
  c === "}";

const NAMED_CHARACTERS = new Set([
  "alarm",
  "backspace",
  "delete",
  "escape",
  "newline",
  "null",
  "nul",
  "return",
  "space",
  "tab",
  "altmode",
  "rubout",
  "linefeed",
  "page",
]);

/** Reads `text`: never throws; what it cannot read is an error with a span. */
export function read(text: string): Read {
  const errors: ReadError[] = [];
  const n = text.length;
  let i = 0;
  let bracket = false;

  const error = (start: number, end: number, message: string) =>
    errors.push({ start, end: Math.max(end, start + 1), message });

  /** Skips whitespace and comments, including datum comments. */
  function skip(): void {
    for (;;) {
      const c = text[i];
      if (c === undefined) return;
      if (isSpace(c)) i++;
      else if (c === ";") {
        while (i < n && text[i] !== "\n") i++;
      } else if (c === "#" && text[i + 1] === "|") blockComment();
      else if (c === "#" && text[i + 1] === "!" && (text[i + 2] === " " || text[i + 2] === "/")) {
        // A shebang line, which Chibi reads as a comment.
        while (i < n && text[i] !== "\n") i++;
      } else if (c === "#" && text[i + 1] === ";") {
        const start = i;
        i += 2;
        // What it leaves out, no one evaluates.
        const before = bracket;
        bracket = true;
        const datum = datumOrEnd();
        bracket = before;
        if (datum === undefined)
          error(start, start + 2, "a datum comment (#;) with no datum after it");
      } else return;
    }
  }

  function blockComment(): void {
    const start = i;
    let depth = 0;
    while (i < n) {
      if (text[i] === "#" && text[i + 1] === "|") {
        depth++;
        i += 2;
      } else if (text[i] === "|" && text[i + 1] === "#") {
        depth--;
        i += 2;
        if (depth === 0) return;
      } else i++;
    }
    error(start, start + 2, "unterminated block comment (#| without |#)");
  }

  /** The next datum, or undefined at the end of the text or at a closing parenthesis (not consumed). */
  function datumOrEnd(): Datum | undefined {
    skip();
    const c = text[i];
    if (c === undefined || c === ")") return undefined;
    return datum();
  }

  function datum(): Datum {
    const start = i;
    const c = text[i] as string;
    if (c === "(") return list(start, c, 1);
    if (c === "'" || c === "`") {
      i++;
      return quoted(start, c);
    }
    if (c === ",") {
      i++;
      if (text[i] === "@") {
        i++;
        return quoted(start, ",@");
      }
      return quoted(start, ",");
    }
    if (c === '"') return string(start);
    if (c === "#") {
      const d = text[i + 1];
      if (d === "(") return list(start, "#(", 2);
      if (d === "u" && text[i + 2] === "8" && text[i + 3] === "(") return list(start, "#u8(", 4);
      if (d === "\\") return character(start);
      if (d === "!") {
        i += 2;
        while (i < n && !isDelimiter(text[i] as string)) i++;
        return { type: "atom", text: text.slice(start, i), start, end: i };
      }
    }
    if (c === "|") return barSymbol(start);
    if (c === "{" || c === "}") {
      i++;
      error(start, i, `unexpected ${c}`);
      return { type: "atom", text: c, start, end: i };
    }
    const word = atom(start);
    if (/^#\d+=$/.test(word.text)) return quoted(start, "#=");
    return word;
  }

  function quoted(start: number, mark: Quoted["mark"]): Quoted {
    const inner = datumOrEnd();
    if (inner === undefined) error(start, i, `nothing after ${mark === "#=" ? "the label" : mark}`);
    return { type: "quoted", mark, datum: inner, start, end: i };
  }

  function list(start: number, open: string, width: number): List {
    i += width;
    const items: Datum[] = [];
    for (;;) {
      const item = datumOrEnd();
      if (item !== undefined) {
        items.push(item);
        continue;
      }
      if (i >= n) {
        error(start, start + width, `missing ) for this ${open}`);
        return { type: "list", open, items, closed: false, start, end: i };
      }
      i++;
      return { type: "list", open, items, closed: true, start, end: i };
    }
  }

  function string(start: number): Str {
    i++;
    while (i < n) {
      const c = text[i];
      if (c === "\\") i += 2;
      else if (c === '"') {
        i++;
        return { type: "string", start, end: i };
      } else i++;
    }
    i = n;
    error(start, start + 1, "unterminated string");
    return { type: "string", start, end: n };
  }

  function barSymbol(start: number): Atom {
    i++;
    while (i < n && text[i] !== "|") i += text[i] === "\\" ? 2 : 1;
    if (i >= n) {
      i = n;
      error(start, start + 1, "unterminated |symbol|");
    } else i++;
    while (i < n && !isDelimiter(text[i] as string)) i++;
    return { type: "atom", text: text.slice(start, i), start, end: i };
  }

  function character(start: number): Atom {
    i += 2;
    if (i < n) i++; // the character itself, even a delimiter
    while (i < n && !isDelimiter(text[i] as string)) i++;
    const name = text.slice(start + 2, i);
    const [first] = [...name];
    const valid =
      name.length > 0 &&
      (first === name ||
        [...name].length === 1 ||
        NAMED_CHARACTERS.has(name) ||
        /^x[0-9a-fA-F]+$/.test(name));
    if (!valid) error(start, i, `#\\${name} is not a character`);
    return { type: "atom", text: text.slice(start, i), start, end: i };
  }

  function atom(start: number): Atom {
    if (text[i] === "[" || text[i] === "]") {
      i++; // a symbol's first character, even a separator
      // One error for the text: other Schemes read them as parentheses, so there will be many.
      if (!bracket) error(start, i, "Chibi-Scheme does not read [ ] as parentheses: write ( )");
      bracket = true;
    }
    while (i < n && !isDelimiter(text[i] as string)) {
      if (text[i] === "|") {
        // |...| inside a symbol
        i++;
        while (i < n && text[i] !== "|") i += text[i] === "\\" ? 2 : 1;
        if (i < n) i++;
      } else i++;
    }
    const word = text.slice(start, i);
    if (word.startsWith("#")) checkHash(word, start);
    return { type: "atom", text: word, start, end: i };
  }

  /** `#t`, `#false`, `#x1F`, `#e1.5`, `#0=`, `#0#`: what may follow `#` in an atom. */
  function checkHash(word: string, start: number): void {
    const body = word.slice(1);
    const ok =
      /^(?:t|f|true|false)$/i.test(body) || /^[xXbBoOdDeEiI]/.test(body) || /^\d+[=#]$/.test(body);
    if (!ok) error(start, start + word.length, `${word} is not valid syntax`);
  }

  const forms: Datum[] = [];
  for (;;) {
    skip();
    if (i >= n) break;
    const c = text[i];
    if (c === ")") {
      error(i, i + 1, ") with no open parenthesis");
      i++;
      continue;
    }
    forms.push(datum());
  }
  return { forms, errors };
}

/** The places of a text, as LSP counts them. */
export class Lines {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }

  position(offset: number): Position {
    return positionAt(this.text, offset);
  }

  offset(position: Position): number {
    return offsetAt(this.text, position);
  }

  range(span: Span): Range {
    return { start: this.position(span.start), end: this.position(span.end) };
  }
}

/** Every atom in a datum, in order, with whether it stands for a name the program uses (not quoted data). */
export function* atoms(datum: Datum, quoted = false): Generator<{ atom: Atom; quoted: boolean }> {
  switch (datum.type) {
    case "atom":
      yield { atom: datum, quoted };
      break;
    case "string":
      break;
    case "quoted": {
      if (!datum.datum) break;
      // A quote makes everything inside data; a quasiquote does so until an unquote.
      const inner = datum.mark === "#=" ? quoted : datum.mark === "'" || datum.mark === "`";
      yield* atoms(datum.datum, inner);
      break;
    }
    case "list": {
      const [head] = datum.items;
      const isQuote = head?.type === "atom" && head.text === "quote" && datum.open === "(";
      for (const item of datum.items) yield* atoms(item, quoted || (isQuote && item !== head));
    }
  }
}

/** The name that each mark stands for. */
const MARKS = { "'": "quote", "`": "quasiquote", ",": "unquote", ",@": "unquote-splicing" };

/** The marks that Scheme evaluates, not those inside data, with the name that each stands for. */
export function* marks(datum: Datum): Generator<Span & { name: string }> {
  if (datum.type === "list") {
    const [head] = datum.items;
    if (head?.type === "atom" && head.text === "quote") return;
    for (const item of datum.items) yield* marks(item);
  } else if (datum.type === "quoted") {
    const { mark, start } = datum;
    if (mark !== "#=") yield { name: MARKS[mark], start, end: start + mark.length };
    else if (datum.datum) yield* marks(datum.datum);
  }
}

/** The atom at `offset`, searching a datum, or undefined. */
export function atomAt(datum: Datum, offset: number): Atom | undefined {
  if (offset < datum.start || offset > datum.end) return undefined;
  switch (datum.type) {
    case "atom":
      return datum;
    case "string":
      return undefined;
    case "quoted":
      return datum.datum ? atomAt(datum.datum, offset) : undefined;
    case "list":
      for (const item of datum.items) {
        const found = atomAt(item, offset);
        if (found) return found;
      }
      return undefined;
  }
}
