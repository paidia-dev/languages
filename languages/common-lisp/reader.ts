/**
 * A reader of Common Lisp text that keeps places: the forms with the span of everything in them,
 * and what is not closed. It says where the editor marks and which text ECL is given as one form;
 * what the text means, ECL's own reader decides. It knows the standard syntax: after a form that
 * changes the reader (`changesReader`) it knows nothing for certain. Offsets count UTF-16 units.
 */

export interface Span {
  start: number;
  end: number;
}

/** A symbol, a number, a character, or any other token. */
export interface Atom extends Span {
  type: "atom";
  text: string;
}

export interface Str extends Span {
  type: "string";
}

export interface List extends Span {
  type: "list";
  items: Datum[];
  closed: boolean;
  /** Whether it is a list and no vector, array or structure (`#(`, `#A(`, `#S(`). */
  plain: boolean;
}

/** A datum with a mark before it: `'`, `` ` ``, `,`, `,@`, `#'`, `#.`, `#1=`; of `#+x y` the `y`. */
export interface Marked extends Span {
  type: "marked";
  mark: string;
  datum: Datum | undefined;
}

export type Datum = Atom | Str | List | Marked;

export interface ReadError extends Span {
  message: string;
}

export interface Read {
  forms: Datum[];
  errors: ReadError[];
}

/** How many lists may be around a place: one forgotten in a loop that writes text would fill the stack. */
const DEEPEST = 1000;

const isSpace = (c: string) => /[\s]/.test(c);
/** What ends a token: a macro character that is one inside tokens too. */
const isDelimiter = (c: string) => isSpace(c) || "()\"';`,".includes(c);

/** Reads `text`. It never throws: what it cannot read is an error with a span. */
export function read(text: string): Read {
  const errors: ReadError[] = [];
  const end = text.length;
  let i = 0;
  /** The lists around the place, and whether the text ends inside something: one error says so. */
  let depth = 0;
  let unfinished = false;

  const error = (start: number, to: number, message: string) =>
    errors.push({ start, end: Math.max(to, start + 1), message });

  function skip(): void {
    for (;;) {
      const c = text[i];
      if (c === undefined) return;
      if (isSpace(c)) i++;
      else if (c === ";") {
        const line = text.indexOf("\n", i);
        i = line < 0 ? end : line + 1;
      } else if (c === "#" && text[i + 1] === "|") {
        const start = i;
        let nested = 0;
        do {
          if (i >= end) {
            unfinished = true;
            error(start, start + 2, "This comment is not closed: |# is missing");
            return;
          }
          const two = text.slice(i, i + 2);
          nested += two === "#|" ? 1 : two === "|#" ? -1 : 0;
          i += two === "#|" || two === "|#" ? 2 : 1;
        } while (nested > 0);
      } else return;
    }
  }

  /** The next datum; none at the end or before a closing parenthesis. */
  function next(): Datum | undefined {
    skip();
    return i >= end || text[i] === ")" ? undefined : datum();
  }

  function marked(start: number, mark: string): Marked {
    i = start + mark.length;
    const inner = next();
    if (!inner) error(start, i, `Nothing comes after ${mark}`);
    return { type: "marked", mark, datum: inner, start, end: inner?.end ?? i };
  }

  function list(start: number, open: number, plain: boolean): List {
    i = open + 1;
    const items: Datum[] = [];
    if (++depth > DEEPEST) {
      if (!unfinished) error(open, i, `More than ${DEEPEST} lists are around this one`);
      unfinished = true;
      i = end;
    }
    for (;;) {
      const item = next();
      if (item) items.push(item);
      else if (i >= end) {
        // Of the lists that are not closed the outermost: the inner ones may be right.
        if (--depth === 0 && !unfinished) error(open, open + 1, "This parenthesis is not closed");
        return { type: "list", items, closed: false, plain, start, end };
      } else {
        i++;
        depth--;
        return { type: "list", items, closed: true, plain, start, end: i };
      }
    }
  }

  /** What `quote` ends, with a backslash before a character that is meant itself. */
  function enclosed(start: number, quote: string, what: string): void {
    i++;
    while (i < end && text[i] !== quote) i += text[i] === "\\" ? 2 : 1;
    if (i >= end) {
      i = end;
      unfinished = true;
      error(start, start + 1, `This ${what} is not closed: ${quote} is missing`);
    } else i++;
  }

  function token(start: number): Atom {
    while (i < end && !isDelimiter(text[i] as string)) {
      if (text[i] === "|") enclosed(i, "|", "symbol");
      else i += text[i] === "\\" ? 2 : 1;
    }
    i = Math.min(Math.max(i, start + 1), end);
    return { type: "atom", text: text.slice(start, i), start, end: i };
  }

  function dispatch(start: number): Datum {
    const [, number = "", kind = ""] = /^#(\d*)([\s\S]?)/.exec(text.slice(start, start + 24)) ?? [];
    const mark = `#${number}${kind}`;
    i = start + mark.length;
    switch (kind.toLowerCase()) {
      case "(":
        return list(start, i - 1, false);
      case "'":
      case ".":
      case "=":
      case "p":
        return marked(start, mark);
      case "a":
      case "s":
      case "c": {
        const inner = next();
        if (inner?.type === "list") return { ...inner, plain: false, start };
        return { type: "marked", mark, datum: inner, start, end: inner?.end ?? i };
      }
      case "+":
      case "-": {
        // The feature decides whether the datum is read; here it is there either way.
        next();
        const inner = next();
        if (!inner) error(start, start + mark.length, `Nothing comes after ${mark}`);
        return { type: "marked", mark, datum: inner, start, end: inner?.end ?? i };
      }
      case "\\":
        // The character itself, also one that ends a token.
        i += (text.codePointAt(i) ?? 0) > 0xffff ? 2 : 1;
        return token(start);
      default:
        return token(start);
    }
  }

  function datum(): Datum {
    const start = i;
    switch (text[i]) {
      case "(":
        return list(start, start, true);
      case "'":
      case "`":
        return marked(start, text[i] as string);
      case ",":
        return marked(start, /^,[@.]/.test(text.slice(i, i + 2)) ? text.slice(i, i + 2) : ",");
      case '"':
        enclosed(start, '"', "string");
        return { type: "string", start, end: i };
      case "#":
        return dispatch(start);
      default:
        return token(start);
    }
  }

  const forms: Datum[] = [];
  for (skip(); i < end; skip()) {
    if (text[i] === ")") {
      error(i, i + 1, "This parenthesis closes nothing");
      i++;
    } else forms.push(datum());
  }
  return { forms, errors };
}

/** Every datum in `form`, itself first, in the order of the text. */
export function* within(form: Datum): Generator<Datum> {
  yield form;
  if (form.type === "list") for (const item of form.items) yield* within(item);
  else if (form.type === "marked" && form.datum) yield* within(form.datum);
}

/** The name a symbol has, as Common Lisp reads it: in capitals, its package apart. */
export function nameOf({ text }: Atom): { name: string; package?: string } {
  const at = text.search(/(?<=[^:#]):|^:/);
  // But for what is between bars or after a backslash.
  const upper = (part: string) =>
    part.replace(
      /\|([^|]*)\||\\(.)|[^|\\]+/gs,
      (all, bars?: string, one?: string) => bars ?? one ?? all.toUpperCase(),
    );
  if (text.startsWith("#:")) return { name: upper(text.slice(2)) };
  if (at < 0) return { name: upper(text) };
  return {
    name: upper(text.slice(at).replace(/^::?/, "")),
    package: at === 0 ? "KEYWORD" : upper(text.slice(0, at)),
  };
}

/** The operator of a form such as `(defun ...)`, in capitals. */
export function operatorOf(form: Datum | undefined): string | undefined {
  if (form?.type !== "list" || !form.plain) return undefined;
  const [head] = form.items;
  return head?.type === "atom" ? nameOf(head).name : undefined;
}

/** The innermost plain list around an offset, with the datum it is in at the top. */
export function listAt(form: Datum, offset: number): List | undefined {
  let found: List | undefined;
  for (const datum of within(form))
    if (datum.type === "list" && datum.plain && datum.start <= offset && offset <= datum.end)
      found = datum;
  return found;
}

const READER = new Set([
  "SET-MACRO-CHARACTER",
  "SET-DISPATCH-MACRO-CHARACTER",
  "MAKE-DISPATCH-MACRO-CHARACTER",
  "SET-SYNTAX-FROM-CHAR",
  "COPY-READTABLE",
  "READTABLE-CASE",
  "*READTABLE*",
  "*READ-BASE*",
]);

/** The name in a form by which it may change how the text after it is read. */
export function changesReader(form: Datum): Atom | undefined {
  for (const datum of within(form))
    if (datum.type === "atom" && READER.has(nameOf(datum).name)) return datum;
  return undefined;
}
