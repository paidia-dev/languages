/**
 * What the Lean package's Run shows, from Lean's messages: each command's output (`#eval`,
 * `#check`, `#print`, what a program printed) as text, in the document's order, and its
 * problems as diagnostics. A document that defines `main` is run too, as `lean --run` does
 * (program.ts), with the reader's input and arguments. Pure, so that unit tests import it.
 */
import { MOST_RUN, within } from "../_remote/messages.ts";
import { upTo } from "../_remote/stopped.ts";

export interface Position {
  line: number;
  character: number;
}

export interface Range {
  start: Position;
  end: Position;
}

export interface Diagnostic {
  range: Range;
  fullRange?: Range;
  /** LSP's: 1 error, 2 warning, 3 information, 4 hint. */
  severity?: number;
  message: string;
  /** A message Lean marks as one an editor need not show (`logInfo` of a linter, say). */
  isSilent?: boolean;
}

export interface Rendered {
  status: "ok" | "error";
  items: { kind: string; data: unknown }[];
}

export const INFORMATION = 3;

/**
 * The output and the problems of a checked document. Lean gives a command's output as
 * information (3), and warnings and errors as 2 and 1; hints (4) are the editor's.
 *
 * `firstLine` is where the reader's code starts, after the page's own lines, and `lines` how many
 * the document has: output of the page's lines is not shown, output of what follows the document
 * (the run of `main`) is, and a problem in what follows is placed at the document's end,
 * since it has no place in the text. Of messages longer than `MOST_RUN` it shows a part of each
 * command's (languages/_remote/messages.ts).
 */
export function renderRun(
  list: readonly Diagnostic[],
  firstLine = 0,
  lines = Number.POSITIVE_INFINITY,
): Rendered {
  const place = (range: Range): Range => {
    if (range.start.line < lines) return range;
    const end = { line: Math.max(0, lines - 1), character: 0 };
    return { start: end, end };
  };
  const shown = list.filter((d) => {
    const severity = d.severity ?? 1;
    if (d.isSilent) return false;
    if (severity === INFORMATION) return d.range.start.line >= firstLine && d.message !== "";
    return severity <= 2;
  });
  const sorted = within(shown, MOST_RUN).sort(
    (a, b) =>
      a.range.start.line - b.range.start.line || a.range.start.character - b.range.start.character,
  );
  const items: Rendered["items"] = [];
  const problems: { range: Range; severity: number; message: string; source: string }[] = [];
  let failed = false;
  for (const d of sorted) {
    const severity = d.severity ?? 1;
    if (severity === INFORMATION)
      items.push({
        kind: "text/plain",
        data: d.message.endsWith("\n") ? d.message : `${d.message}\n`,
      });
    else {
      if (severity === 1) failed = true;
      problems.push({ range: place(d.range), severity, message: d.message, source: "lean" });
    }
  }
  if (problems.length > 0)
    items.push({ kind: "application/vnd.playground.diagnostics+json", data: problems });
  return { status: failed ? "error" : "ok", items };
}

/** A program to run. */
export interface Program {
  text: string;
  /** Its file's name, which Lean's messages about a panic have. */
  name: string;
  stdin: string;
  argv: readonly string[];
}

/**
 * Runs a program, hands on what it prints, and gives the sentence on how it ended, if that was not well.
 * It rejects once `signal` is aborted, and then nothing of the program computes any more.
 */
export type RunProgram = (
  program: Program,
  print: (stream: "stdout" | "stderr", text: string) => void,
  signal: AbortSignal,
) => Promise<string | undefined>;

/** A text whose proofs are judged: all of it, the page's hidden lines at its start, and the page's tests. */
export interface Proofs {
  text: string;
  hidden: string;
  tests: string;
}

/**
 * Judges the proofs that the page asks for: `report` gets the lines of judge.lean. It answers with why it could
 * not, and rejects once `signal` is aborted.
 */
export type JudgeProofs = (
  proofs: Proofs,
  report: (text: string) => void,
  signal: AbortSignal,
) => Promise<string | undefined>;

/** The first `count` lines of a text. */
export const firstLinesOf = (text: string, count: number): string =>
  text
    .split("\n")
    .slice(0, count)
    .map((line) => `${line}\n`)
    .join("");

/** What a program is told to have done whose stack was too small for it. */
export const OVERFLOWED = "Stack overflow: the program calls itself too deeply.";

/** The line between what `lean --run` prints of the check, first, and what the program prints. */
const MARK = "«paidia» the program begins";

/** `text` with a command at its end that prints the mark. */
export const withMark = (text: string): string => `${text}\n#eval _root_.IO.println "${MARK}"\n`;

/**
 * Hands on what `lean --run` prints after the mark: the messages before it are known from Lean's
 * server. If there is no mark, Lean did not come to run the program, and all it said is handed on.
 */
export function afterMessages(hand: (text: string) => void) {
  let begun = false;
  let before = "";
  return {
    read(text: string): void {
      if (begun) {
        hand(text);
        return;
      }
      before += text;
      const at = before.indexOf(`${MARK}\n`);
      if (at < 0) {
        // The mark may be cut in two; of messages without it their end is enough.
        before = before.slice(-MOST_RUN);
        return;
      }
      begun = true;
      const rest = before.slice(at + MARK.length + 1);
      if (rest !== "") hand(rest);
    },
    end(): void {
      if (!begun && before !== "") hand(before);
    },
  };
}

/** How Lean says, on its standard error, that the stack overflowed: in C++'s words in some threads. */
const DYING =
  /^(?:terminate called after throwing|deep recursion was detected at|\s*Stack overflow detected)/m;
const OVERFLOW = /deep recursion was detected at|Stack overflow detected/;

/**
 * Hands on what a program writes to its standard error, without what Lean writes there at a stack overflow: its
 * advice on Lean's command line and a line for each call. `stop` is called at an overflow.
 */
export function withoutTrace(hand: (text: string) => void, stop: () => void) {
  let last: string | undefined;
  let overflowed = false;
  return {
    read(text: string): void {
      if (overflowed) return;
      if (last === undefined) {
        const at = DYING.exec(text)?.index;
        if (at === undefined) {
          hand(text);
          return;
        }
        if (at > 0) hand(text.slice(0, at));
        last = "";
        text = text.slice(at);
      }
      last = (last + text).slice(0, 4096);
      if (!OVERFLOW.test(last)) return;
      overflowed = true;
      stop();
    },
    overflowed: () => overflowed,
  };
}

/** Calls `then` each time that what Lean's server writes to its standard error says so. */
export function overflows(then: () => void): (text: string) => void {
  let last = "";
  return (text) => {
    last += text;
    const found = OVERFLOW.exec(last);
    last = found ? last.slice(found.index + found[0].length) : last;
    last = last.slice(-100);
    if (found) then();
  };
}

/** What Lean warns of at an `#exit`, where it stops reading. */
const EXIT = "using 'exit' to interrupt Lean";

/** The part of a checked document that Lean reads: what is after an `#exit` would not print the mark. */
export function untilExit(text: string, messages: readonly Diagnostic[]): string {
  const exit = messages.find((d) => d.message === EXIT);
  return exit ? upTo(text, exit.range.start) : text;
}

/** Where a text may define `main`: each `main` that follows a word that defines a program. */
export function mains(text: string): Position[] {
  return [...text.matchAll(/(?<=\b(?:def|abbrev|opaque)\s+(?:_root_\.)?«?)main\b/g)].map(
    ({ index }) => {
      const before = text.slice(0, index).split("\n");
      return { line: before.length - 1, character: before.at(-1)?.length ?? 0 };
    },
  );
}

/**
 * Whether Lean's answer to a hover on such a name says that it is `main` itself, not that of a namespace. Lean's
 * list of symbols cannot say it: it leaves out what is behind `… in` or in a `mutual` block.
 */
export function isMain(hover: unknown): boolean {
  const { contents } = (hover ?? {}) as { contents?: { value?: unknown } };
  return /^```lean\nmain\s/.test(String(contents?.value));
}
