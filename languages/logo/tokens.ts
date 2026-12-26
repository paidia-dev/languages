/**
 * Where the words of a Logo text are. jslogo's parser gives its words without their places, so
 * this reads a text as that parser does (`parse` in its logo.js), and the two are matched by
 * position in the list (interpreter.ts).
 */

export interface Token {
  /** What jslogo's parser gives for a word; of a list or an array the source. */
  text: string;
  kind: "word" | "list" | "array";
  /** Offsets in the text; of a list with its brackets. */
  start: number;
  end: number;
}

/** What jslogo calls a minus sign that belongs to the number after it. */
const UNARY_MINUS = "<UNARYMINUS>";
const SPACE = " \f\n\r\t\v";
const QUOTED_END = `${SPACE}[](){}`;
const WORD_END = `${SPACE}[](){}+-*/%^=<>`;
const INFIX = ["+", "-", "*", "/", "%", "^", "=", "<", ">", "<=", ">=", "<>"];
const ARROWS = "←↑→↓";

/** Whether a word stands between its two inputs. */
export const isInfix = (word: string) => INFIX.includes(word);

const isSpace = (c: string) => c !== "" && SPACE.includes(c);
const isDigit = (c: string) => c >= "0" && c <= "9";

/** The characters without comments and `~` at a line's end, a `\` with the one after it. */
class Characters {
  #text: string;
  #limit: number;
  /** Where the next character is. */
  at: number;
  /** Where the last one ended, before any comment. */
  after: number;

  constructor(text: string, start: number, end: number) {
    this.#text = text;
    this.#limit = end;
    this.at = start;
    this.after = start;
    this.#skip();
  }

  #char(offset: number): string {
    return offset < this.#limit ? (this.#text[offset] ?? "") : "";
  }

  peek(): string {
    const c = this.#char(this.at);
    return c === "\\" ? c + this.#char(this.at + 1) : c;
  }

  get(): string {
    const c = this.peek();
    this.at += c === "\\" ? 2 : c.length;
    this.after = Math.min(this.at, this.#limit);
    this.#skip();
    return c;
  }

  #skip(): void {
    for (;;) {
      const c = this.#char(this.at);
      if (c === "~" && this.#char(this.at + 1) === "\n") this.at += 2;
      else if (c === ";") {
        // A comment ends before the line's end, or with a `~` there after it.
        let last = "";
        while (this.peek() !== "" && this.peek() !== "\n") {
          last = this.peek();
          this.at += last.length;
        }
        if (last === "~") this.at++;
      } else return;
    }
  }
}

/** A bracket with no other half: where the parser gives up. */
export type Unmatched = Token;
const lone = (start: number): Unmatched => ({ start, end: start + 1, kind: "word", text: "" });

/** Reads the words from `start` to `end`, up to a bracket that has no other half. */
export function tokenize(
  text: string,
  start = 0,
  end = text.length,
): { tokens: Token[]; unmatched?: Unmatched } {
  const tokens: Token[] = [];
  const from = new Characters(text, start, end);
  const take = (ends: string) => {
    let word = "";
    while (from.peek() !== "" && !ends.includes(from.peek())) {
      const c = from.get();
      word += c.startsWith("\\") ? c.charAt(1) : c;
    }
    return word;
  };
  const digits = () => {
    let word = "";
    while (isDigit(from.peek())) word += from.get();
    return word;
  };

  while (from.peek() !== "") {
    const spaced = isSpace(from.peek());
    while (isSpace(from.peek())) from.get();
    const first = from.peek();
    if (first === "") break;
    const at = from.at;
    let kind: Token["kind"] = "word";
    let word: string | undefined;

    if (first === "[" || first === "{") {
      kind = first === "[" ? "list" : "array";
      const open: { closes: string; at: number }[] = [];
      do {
        const here = from.at;
        const c = from.get();
        if (c === "") {
          const last = open.at(-1)?.at ?? at;
          return { tokens, unmatched: lone(last) };
        }
        if (c === "[" || c === "{") open.push({ closes: c === "[" ? "]" : "}", at: here });
        else if (c === "]" || c === "}") {
          if (open.pop()?.closes !== c) return { tokens, unmatched: lone(here) };
        }
      } while (open.length > 0);
      if (first === "{") {
        // {a b}@0 says at which number the array starts.
        const ended = from.after;
        while (isSpace(from.peek())) from.get();
        if (from.peek() === "@") {
          from.get();
          while (isSpace(from.peek())) from.get();
          if (from.peek() === "-") from.get();
          digits();
        } else from.after = ended;
      }
    } else if (first === "]" || first === "}") {
      return { tokens, unmatched: lone(at) };
    } else if (first === '"') {
      word = take(QUOTED_END);
    } else if (ARROWS.includes(first)) {
      word = from.get();
    } else if (isDigit(first)) {
      word = digits();
      if (from.peek() === ".") word += from.get();
      word += digits();
      if (from.peek() === "e" || from.peek() === "E") {
        word += from.get();
        if (from.peek() === "-" || from.peek() === "+") word += from.get();
        word += digits();
      }
    } else if (WORD_END.includes(first)) {
      word = from.get();
      const pair = word + from.peek();
      if (["<=", ">=", "<>"].includes(pair)) {
        word = pair;
        from.get();
      } else if (word === "-") {
        const before = tokens.at(-1);
        if (
          before === undefined ||
          (before.kind === "word" && (INFIX.includes(before.text) || before.text === "(")) ||
          (spaced && !isSpace(from.peek()))
        )
          word = UNARY_MINUS;
      }
    } else {
      word = take(WORD_END);
    }
    tokens.push({ text: word ?? text.slice(at, from.after), kind, start: at, end: from.after });
  }
  return { tokens };
}

/** A list's own words. */
export const inside = (text: string, list: Token): Token[] =>
  tokenize(text, list.start + 1, list.end - 1).tokens;

/** The word at an offset, however deep in lists; what follows its start, for a quoted one too. */
export function tokenAt(text: string, offset: number): Token | undefined {
  let tokens = tokenize(text).tokens;
  for (;;) {
    const found = tokens.find((t) => t.start <= offset && offset <= t.end && t.kind !== "word");
    const word = tokens.find((t) => t.start <= offset && offset <= t.end && t.kind === "word");
    if (word) return word;
    if (!found || offset === found.start || offset === found.end) return undefined;
    tokens = inside(text, found);
  }
}
