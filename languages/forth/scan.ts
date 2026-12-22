/**
 * What a Forth program says before it runs, for the editor: the words it
 * defines, and what looks wrong with it: a word nobody defined, a definition
 * without an end, or one whose control words do not match, a number too large.
 *
 * These are warnings. Forth has no grammar to check against: a program can
 * define words that read the text after them, or that compile others, so only
 * Gforth can say what is an error, and it does when the program runs. Where a
 * program reads its own text, the scan says nothing (`Scan.problems`).
 */
import type { Known } from "./word.ts";

export interface Token {
  text: string;
  line: number;
  character: number;
}

export interface Definition extends Token {
  /** The word that defined it: `:`, `VARIABLE`, one of the program's. */
  by: string;
  /** The text of a short definition, or its first line. */
  source: string;
  /** The comment after its name, such as `( n -- n )`. */
  effect?: string;
}

export interface Problem {
  token: Token;
  message: string;
}

export interface Scan {
  definitions: Definition[];
  problems: Problem[];
  /** The words of the program: what is not in a comment or a text. */
  words: Token[];
}

const set = (words: string) => new Set(words.split(" "));

/** The words that take a name which must be there already. */
const USING = set("' ['] POSTPONE [COMPILE] TO IS +TO ACTION-OF DEFER@ SEE `");
/** The words that take a name and define nothing. */
const TAKING = set(
  "CHAR [CHAR] INCLUDE REQUIRE [DEFINED] [UNDEFINED] [IFDEF] [IFUNDEF] PARSE-NAME PARSE-WORD REPLACE-WORD HELP LOCATE WHERE",
);
/** The words after which the rest may be read in a way the scan does not know. */
const READING = set(
  "PARSE PARSE-NAME PARSE-WORD WORD REFILL EVALUATE >IN SOURCE RESTORE-INPUT INCLUDE REQUIRE INCLUDED REQUIRED INCLUDE-FILE EXECUTE-PARSING [IF] [ELSE] [IFDEF] [IFUNDEF] HEX BINARY OCTAL BASE SET-ORDER SET-CURRENT ALSO >ORDER WORDLIST VOCABULARY INTERPRET RECOGNIZE NEXTNAME ] \\\\\\",
);

/**
 * The control words, each a change to a stack of places: a jump forward still
 * open (`IF`), a place to go back to (`BEGIN`), a counted loop (`DO`), a
 * choice (`CASE`) and its branch (`OF`).
 */
type Place = "IF" | "BEGIN" | "DO" | "CASE" | "OF";
const CLOSES: Record<string, [Place, ...string[]]> = {
  ELSE: ["IF"],
  THEN: ["IF"],
  ENDIF: ["IF"],
  WHILE: ["BEGIN"],
  UNTIL: ["BEGIN"],
  AGAIN: ["BEGIN"],
  REPEAT: ["BEGIN", "WHILE"],
  LOOP: ["DO"],
  "+LOOP": ["DO"],
  "-LOOP": ["DO"],
  NEXT: ["DO"],
  OF: ["CASE"],
  "?OF": ["CASE"],
  ENDOF: ["OF"],
  ENDCASE: ["CASE"],
};
const OPENS: Record<string, Place> = {
  IF: "IF",
  "?DUP-IF": "IF",
  AHEAD: "IF",
  ELSE: "IF",
  BEGIN: "BEGIN",
  DO: "DO",
  "?DO": "DO",
  "+DO": "DO",
  "-DO": "DO",
  "U+DO": "DO",
  "U-DO": "DO",
  FOR: "DO",
  CASE: "CASE",
  OF: "OF",
  "?OF": "OF",
};
/** What closes each open control word, for the messages. */
const CLOSED_BY: Record<Place, string> = {
  IF: "`THEN`",
  BEGIN: "`UNTIL`, `AGAIN` or `REPEAT`",
  DO: "`LOOP`",
  CASE: "`ENDCASE`",
  OF: "`ENDOF`",
};
/** Control words of other kinds: the scan does not match a definition with one of them. */
const OTHER_CONTROL = set(
  "TRY IFERROR RESTORE ENDTRY RECOVER ENDTRY-IFERROR CONTOF NEXT-CASE DONE CS-PICK CS-ROLL CS-DROP [: ;] [{: ]] [[ MEM+DO MEM-DO ARRAY>MEM ?DUP-0=-IF BUT YET",
);

/** What Gforth can read as a number, a character or a text; it checks them itself. */
const LITERAL = /^(?:[+-]?[0-9]|[+-]?\.[0-9]|[$%&#][+-]?[0-9a-z]|'.|"|`|->|<.+>$|\$\{|.+:.+)/iu;

/** The base a number says it is in. */
const BASES: Record<string, number> = { "": 10, "#": 10, "&": 10, $: 16, "0x": 16, "%": 2 };

/** Whether it is a number of one cell in which Gforth keeps only the lower bits. */
function tooLarge(text: string): boolean {
  const [, minus, prefix = "", after, digits = ""] =
    /^(-?)(0x|[$%&#]?)(-?)([0-9a-z]+)$/i.exec(text) ?? [];
  const base = BASES[prefix.toLowerCase()];
  const isDigit = (digit: string) => !Number.isNaN(Number.parseInt(digit, base));
  if (![...digits].every(isDigit)) return false;
  return Number.parseInt(digits, base) > (minus || after ? 2 ** 31 : 2 ** 32 - 1);
}

/** The words of a line. */
class Line {
  private at = 0;
  private readonly text: string;
  private readonly line: number;
  constructor(text: string, line: number) {
    this.text = text;
    this.line = line;
  }

  next(): Token | undefined {
    while (/\s/.test(this.text.charAt(this.at))) this.at++;
    if (this.at >= this.text.length) return undefined;
    const character = this.at;
    while (this.at < this.text.length && !/\s/.test(this.text.charAt(this.at))) this.at++;
    return { text: this.text.slice(character, this.at), line: this.line, character };
  }

  /** Skips the text up to `end`, and says whether it is there. */
  until(end: string, escapes = false): boolean {
    for (let at = this.at; at < this.text.length; at++) {
      if (escapes && this.text.charAt(at) === "\\") at++;
      else if (this.text.charAt(at) === end) {
        this.at = at + 1;
        return true;
      }
    }
    this.at = this.text.length;
    return false;
  }
}

const quoted = (word: string) => `\`${word}\``;

export const rangeOf = ({ line, character, text }: Token) => ({
  start: { line, character },
  end: { line, character: character + text.length },
});

interface Open {
  /** `:` or `:NONAME`; none for the control words outside a definition. */
  by?: Token;
  name?: Token;
  control: { token: Token; kind: Place }[];
  /** False once a word the scan does not know may have changed `control`. */
  matched: boolean;
  /** Whether it uses a defining word, so that it takes a name itself. */
  defining: boolean;
  locals: Set<string>;
}
const nothing = (): Open => ({ control: [], matched: true, defining: false, locals: new Set() });

/** Scans a program, given the words Gforth has. */
export function scan(source: string, { builtin, naming }: Known): Scan {
  const lines = source.split("\n");
  const definitions: Definition[] = [];
  const problems: Problem[] = [];
  const words: Token[] = [];
  const known = new Map<string, { defining: boolean; immediate: boolean }>();
  let sure = true;
  /** The comment, or the names of locals, that goes on in the next line. */
  let comment: Token | undefined;
  let locals: { names: boolean; end: string } | undefined;
  let open = nothing();

  const wrong = (token: Token, message: string) => problems.push({ token, message });
  const undefinedWord = (token: Token) => wrong(token, `undefined word: ${token.text}`);
  const define = (token: Token, by: string, defining = false) => {
    known.set(token.text.toUpperCase(), { defining, immediate: false });
    const line = lines[token.line] ?? "";
    const effect = /\(\s([^)]*--[^)]*)\)/.exec(line.slice(token.character))?.[1]?.trim();
    definitions.push({ ...token, by, source: line.trim(), ...(effect ? { effect } : {}) });
  };

  /** The control word that is still open, and what would close it. */
  const without = ({ token, kind }: Open["control"][number]) => {
    const end = token.text.toUpperCase() === "WHILE" ? "`REPEAT` or `THEN`" : CLOSED_BY[kind];
    wrong(token, `${quoted(token.text)} without ${end}`);
  };
  const control = (token: Token, name: string) => {
    const [wants, also] = CLOSES[name] ?? [];
    if (wants) {
      const last = open.control.at(-1);
      if (last?.kind !== wants) {
        // One it could close is open below another, which then is the one without an end.
        if (last && open.control.some((c) => c.kind === wants)) without(last);
        else wrong(token, `${quoted(token.text)} without ${quoted(wants)}`);
        open.matched = false;
        return;
      }
      open.control.pop();
      if (also) {
        if (open.control.at(-1)?.kind !== "IF") {
          wrong(token, `${quoted(token.text)} without ${quoted(also)}`);
          open.matched = false;
          return;
        }
        open.control.pop();
      }
      // `WHILE` leaves a way out below the place to go back to; `CASE` stays open for its branches.
      if (name === "WHILE") open.control.push({ token, kind: "IF" }, last);
      if (OPENS[name] === "OF") open.control.push(last);
    }
    const opens = OPENS[name];
    if (opens) open.control.push({ token, kind: opens });
  };
  /** What a definition, or the program, leaves open. */
  const unclosed = () => {
    const last = open.control.at(-1);
    if (last && open.matched) without(last);
  };
  const noEnd = (by: Token) => {
    const of = open.name ? `of ${quoted(open.name.text)}` : "without a name";
    wrong(by, `the definition ${of} has no \`;\``);
  };

  for (const [at, text] of lines.entries()) {
    const line = new Line(text, at);
    if (comment) {
      if (!line.until(")")) continue;
      comment = undefined;
    }
    for (let token = line.next(); token; token = line.next()) {
      const name = token.text.toUpperCase();
      if (locals) {
        // `{: a b | c -- d :}`: what follows `--` is a comment.
        if (name === locals.end) locals = undefined;
        else if (name === "--") locals.names = false;
        else if (locals.names && name !== "|") open.locals.add(name);
        continue;
      }
      if (name === "\\" || name === "\\G") break;
      if (name === "(") {
        if (!line.until(")")) comment = token;
        continue;
      }
      words.push(token);
      if (open.locals.has(name)) continue;

      const own = known.get(name);
      if (own) {
        // A program's own defining word takes the name after it, when it runs.
        const defines = own.defining && !open.by ? line.next() : undefined;
        if (defines) {
          words.push(defines);
          define(defines, token.text);
        }
        // It may compile control words.
        if (own.immediate) open.matched = false;
        continue;
      }
      if (!builtin.has(name)) {
        if (!LITERAL.test(token.text)) undefinedWord(token);
        else if (tooLarge(token.text)) wrong(token, `${token.text} does not fit a cell of 32 bits`);
        continue;
      }

      if (READING.has(name)) sure = false;
      if (OTHER_CONTROL.has(name)) open.matched = false;
      if (name === ".(" || name.endsWith('"')) {
        line.until(name === ".(" ? ")" : '"', name === 'S\\"');
        continue;
      }

      if (name === ":" || name === ":NONAME") {
        // One no further in than the definition around it begins the next, which that one's
        // missing `;` runs into; any other is in a word that defines.
        if (open.by && token.character > open.by.character) {
          open.defining = true;
          sure = false;
          continue;
        }
        if (open.by) noEnd(open.by);
        else unclosed();
        open = { ...nothing(), by: token };
        const defines = name === ":" ? line.next() : undefined;
        if (defines) {
          words.push(defines);
          open.name = defines;
        }
        continue;
      }
      if (name === ";") {
        unclosed();
        if (open.name) define(open.name, ":", open.defining);
        open = nothing();
        continue;
      }
      if (name === "IMMEDIATE") {
        const last = definitions.at(-1);
        const entry = last && known.get(last.text.toUpperCase());
        if (entry) entry.immediate = true;
        continue;
      }
      if (name === "{" || name === "{:") {
        locals = { names: true, end: name === "{" ? "}" : ":}" };
        continue;
      }

      if (USING.has(name)) {
        // `'` in a definition reads when the word runs, not here.
        if (open.by && name === "'") {
          sure = false;
          continue;
        }
        const used = line.next();
        if (!used) continue;
        words.push(used);
        const uses = used.text.toUpperCase();
        if (!builtin.has(uses) && !known.has(uses) && !open.locals.has(uses)) undefinedWord(used);
        // A word that compiles a defining word may be one.
        if (naming.has(uses) || uses === ":") open.defining = true;
        continue;
      }
      if (TAKING.has(name)) {
        const taken = line.next();
        if (taken) words.push(taken);
        continue;
      }
      if (naming.has(name)) {
        if (open.by) {
          open.defining = true;
          continue;
        }
        const defines = line.next();
        if (defines) {
          words.push(defines);
          define(defines, token.text);
        }
        // `SYNONYM new old`.
        const old = name === "SYNONYM" ? line.next() : undefined;
        if (old) words.push(old);
        continue;
      }
      if (open.matched && (CLOSES[name] || OPENS[name])) control(token, name);
    }
  }
  if (comment) wrong(comment, "the comment has no `)`");
  if (open.by) noEnd(open.by);
  else unclosed();
  return { definitions, problems: sure ? problems : [], words };
}
