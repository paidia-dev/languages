/**
 * What the package reads from the text of a program itself, its queries and whether it has a
 * `main`, and Elpi's messages in the package's words. Elpi has no syntax for a query in a file;
 * here it is a comment, so that the program stays one that Elpi's command runs. Pure, so that unit
 * tests import it.
 */

/** A query of the document, `% ?- goal.`: it may go on over the comment lines after it. */
export interface Query {
  /** The goal, without what marks the lines as comments. */
  goal: string;
  /** Where the goal is in the document. */
  start: number;
  end: number;
  /** For each UTF-16 unit of the goal, and its end, the offset in the document. */
  places: number[];
}

const FIRST = /^[ \t]*%+[ \t]*\?-[ \t]*/;
const NEXT = /^[ \t]*%+[ \t]?/;
/** The full stop that ends a goal, with nothing but white space after it. */
const ENDED = /\.[ \t\r]*$/;

/** The queries of a document from `from` on (an offset). */
export function queriesOf(text: string, from = 0): Query[] {
  const queries: Query[] = [];
  let open: { goal: string; places: number[] } | undefined;
  const close = () => {
    if (!open) return;
    const goal = open.goal.trimEnd();
    const places = open.places.slice(0, goal.length);
    const end = (places.at(-1) ?? 0) + 1;
    if (goal) queries.push({ goal, start: places[0] as number, end, places: [...places, end] });
    open = undefined;
  };
  const read = (line: string, offset: number, skipped: number) => {
    if (!open) return;
    if (open.goal) {
      open.goal += "\n";
      open.places.push(offset);
    }
    for (let i = skipped; i < line.length; i++) {
      open.goal += line[i];
      open.places.push(offset + i);
    }
    if (ENDED.test(line)) close();
  };
  let offset = 0;
  for (const line of text.split("\n")) {
    const first = FIRST.exec(line);
    const next = NEXT.exec(line);
    if (first) {
      close();
      if (offset >= from && line.trimEnd().length > first[0].length) {
        open = { goal: "", places: [] };
        read(line, offset, first[0].length);
      }
    } else if (next) read(line, offset, next[0].length);
    else close();
    offset += line.length + 1;
  }
  close();
  return queries;
}

/** The text with its comments and strings as blanks of the same length. */
export function code(text: string): string {
  const blank = (s: string) => s.replace(/[^\n]/g, " ");
  return text.replace(/"(?:[^"\\]|\\[\s\S])*"|%[^\n]*|\/\*[\s\S]*?\*\//g, blank);
}

/** Whether a program has a `main`, or at least speaks of one. */
export const hasMain = (text: string): boolean =>
  /(?<![\w\-'>!?.])main(?![\w\-'>!?])/.test(code(text));

/**
 * What ended Elpi, in words. An error of Elpi's own, also one the program throws, has a
 * `component` and is told as it is; the others are OCaml's exceptions and the browser's errors.
 */
export function reason(error: unknown): string {
  const { component, message = String(error) } = error as { component?: string; message?: string };
  if (component !== undefined) return message;
  if (/^caml_\w+ not implemented$/.test(message))
    return "The program asks for something of the operating system that a browser does not give.";
  if (message === "int_of_string") return "A text is no whole number, or the number is too large.";
  if (/call stack|too much recursion|^stack overflow$/i.test(message))
    return "The program goes deeper than the browser's stack.";
  if (/out of memory|allocation/i.test(message))
    return "The program needs more memory than the browser gives.";
  return message;
}

/**
 * Whether a program ended itself by `halt`. With terms after it, `halt` is how a program tells an
 * error: `std.fatal-error` is defined by it.
 */
export const isHalt = (error: unknown): boolean =>
  (error as { component?: string }).component !== undefined && reason(error) === "halt";

const PLACE = /File "([^"]*)", line (\d+), column \d+, characters? \d+(?:-\d+)?/g;

/**
 * A message with its places in words that hold whatever lines are hidden before the code:
 * `line` (from 1) is the message's own, in `source`.
 */
export function placed(message: string, source: string, line: number): string {
  return message.replace(PLACE, (_, file: string, at: string) => {
    if (file !== source) return `${file}, line ${at}`;
    const lines = Number(at) - line;
    if (lines === 0) return "this line";
    const n = Math.abs(lines);
    return `${n} line${n === 1 ? "" : "s"} ${lines < 0 ? "above" : "below"}`;
  });
}
