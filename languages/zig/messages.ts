/**
 * What Zig says of a program, for the page: its errors, each with its place in the document, its
 * notes, and the calls that lead there where an error is in the library.
 */
import type { Item, Range } from "@paidia/protocol";
import type { ServerDiagnostic } from "@paidia/worker";
import type { Ran } from "../cc/commands.ts";
import { shownName } from "./places.ts";
import { MAIN, type Source } from "./source.ts";

export const stderr = (text: string, source?: Range): Item => ({
  kind: "text/x-ansi",
  data: { stream: "stderr", text },
  ...(source ? { source } : {}),
});

/** An error with what belongs to it. */
export interface Message {
  /** Zig's words. */
  message: string;
  range?: Range;
  /** What Zig says to explain it: at a place in the document, or with the place in its words. */
  notes: { message: string; range?: Range }[];
  /** All of it as Zig prints it, with the reader's places. */
  text: string;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: the escape of a colour
const COLOUR = /\x1b\[[\d;]*m/g;
const PLACE = /^(\S[^:]*):(\d+):(\d+): (error|note): (.*)$/;
/** `    show__func_0: main.zig:4:20`: one that refers to what the error is in. */
const REFERENCE = /^ {4}(.*): (\S[^:]*):(\d+):(\d+)$/;
/** `    ~~^~~~`: below a line of the code, what is meant in it. */
const UNDERLINE = /^( *)(~*\^~*)$/;
/** What starts every program; it says nothing of the reader's. */
const START = /^std\/(?:start|std)\.zig$/;
const TRACE = "referenced by:";

/** How a path is shown: the library's files as `std/fmt.zig`, a site's as `name/root.zig`. */
export const shownPath = (path: string) => path.replace(/^(?:\/lib|\.libraries)\//, "");

/** A place in Zig's words, as the reader knows it. */
export function shownPlace(source: Source, path: string, line: number, column: number): string {
  if (path !== MAIN) return `${shownPath(path)}:${line}:${column}`;
  const at = source.place(line);
  return `${at.file}:${at.line}:${column}`;
}

/** The errors in Zig's text, in its order. */
export function messages(output: string, source: Source): Message[] {
  const all: Message[] = [];
  /** Goes on with the words of an error or a note. */
  let words: ((more: string) => void) | undefined;
  /** What the next underline measures. */
  let underlined: { of: { range?: Range }; line: number } | undefined;
  /** The references that are shown wait for the first one. */
  let heading: string | undefined;
  const lines = output.split("\n");
  for (const [i, shown] of lines.entries()) {
    const line = shown.replace(COLOUR, "");
    const [, path = "", row, column, kind, said = ""] = PLACE.exec(line) ?? [];
    const last = all.at(-1);
    if (row !== undefined || line.startsWith("error: ")) {
      const place = shownPlace(source, path, Number(row), Number(column));
      const text = `${row === undefined ? shown : shown.replace(`${path}:${row}:${column}`, place)}\n`;
      if (kind === "note" && last) {
        last.text += text;
        const range = path === MAIN ? source.range(Number(row), Number(column), 1) : undefined;
        const message = range || path === "" ? said : `${said} (${place})`;
        const note = { message, ...(range ? { range } : {}) };
        last.notes.push(note);
        words = (more) => {
          note.message += `\n${more}`;
        };
        underlined = range && { of: note, line: Number(row) };
        continue;
      }
      const next: Message = {
        message: row === undefined ? line.slice("error: ".length) : said,
        notes: [],
        text,
      };
      if (path === MAIN) {
        const range = source.range(Number(row), Number(column), 1);
        if (range) next.range = range;
        underlined = { of: next, line: Number(row) };
      } else {
        underlined = undefined;
        if (source.has(path)) next.range = source.naming(path);
        // The editor shows it in the document.
        if (row !== undefined) next.message = `${shownPath(path)}:${row}: ${next.message}`;
      }
      all.push(next);
      words = (more) => {
        next.message += `\n${more}`;
      };
      continue;
    }
    if (!last) continue;
    if (line === TRACE) {
      heading = shown;
      words = undefined;
      continue;
    }
    const [, name = "", from = "", at, character] = REFERENCE.exec(line) ?? [];
    if (at !== undefined && heading !== undefined) {
      if (START.test(shownPath(from))) continue;
      if (heading !== "") last.text += `${heading}\n`;
      heading = "";
      last.text += `    ${shownName(name)}: ${shownPlace(source, from, Number(at), Number(character))}\n`;
      // An error in the library is shown where the reader's code leads to it.
      if (last.range || from !== MAIN) continue;
      const range = expression(source, Number(at), Number(character));
      if (range) last.range = range;
      continue;
    }
    if (/^\s+\d+ reference\(s\) hidden/.test(line)) continue;
    last.text += `${shown}\n`;
    // The line of the code stands before its underline; what comes before that are more words.
    const [, before = "", length] = UNDERLINE.exec(line) ?? [];
    if (length !== undefined && underlined) {
      const range = source.range(underlined.line, before.length + 1, length.length);
      if (range) underlined.of.range = range;
      underlined = undefined;
    }
    if (length !== undefined || line === "") words = undefined;
    else if (!UNDERLINE.test((lines[i + 1] ?? "").replace(COLOUR, ""))) words?.(line.trim());
  }
  for (const message of all) {
    message.text = message.text.replace(/\n{2,}$/, "\n");
    if (message.text.includes("\x1b[")) message.text += "\x1b[0m";
  }
  return all;
}

/** What a reference names, to underline: a call's place is its parenthesis, after `std.debug.print`. */
function expression(source: Source, line: number, column: number): Range | undefined {
  const end = source.position(line, column);
  if (!end) return undefined;
  const called = /[\w.@]*$/.exec(source.line(end.line).slice(0, end.character))?.[0].length ?? 0;
  return called > 0
    ? { start: { ...end, character: end.character - called }, end }
    : { start: end, end: { ...end, character: end.character + 1 } };
}

/** What Zig says of a text, and why it stopped if it did not end by itself. */
export function said({ ok, stderr: output, stopped }: Ran, source: Source): Message[] {
  if (stopped !== undefined) {
    // Zig's own fault: its last words say which, after what it was reading.
    const why = /^panic: (.*)$/m.exec(output)?.[1];
    const message = why === undefined ? stopped : `Zig cannot compile this program: ${why}`;
    return [{ message, notes: [], text: `error: ${message}\n` }];
  }
  const all = messages(output, source);
  if (!ok && all.length === 0)
    return [{ message: output.trim(), notes: [], text: `error: ${output.trim()}\n` }];
  return all;
}

export const items = (messages: Message[]): Item[] =>
  messages.map(({ text, range }) => stderr(text, range));

/** The same for the editor, of the document `uri`. One without a place there stands where the code starts. */
export const diagnostics = (
  messages: Message[],
  source: Source,
  uri: string,
): ServerDiagnostic[] => {
  const start = { line: source.firstLine, character: 0 };
  return messages.map(({ message, range, notes }) => ({
    range: range ?? { start, end: start },
    severity: 1,
    source: "zig",
    message: [
      message,
      ...notes.flatMap((note) => (note.range ? [] : [`note: ${note.message}`])),
    ].join("\n"),
    relatedInformation: notes.flatMap(({ message, range }) =>
      range ? [{ location: { uri, range }, message }] : [],
    ),
  }));
};
