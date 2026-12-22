/**
 * The names and lines a reader sees. The document is one text: a page's hidden lines, then the
 * reader's code. The reader's lines count from 1, as the editor shows them, and a hidden line is
 * one of `setup.dart`, counted from its own start.
 */
import type { Diagnostic, Position } from "@paidia/worker";
import type { Call } from "./stack.ts";

/** The document's name. */
export const MAIN = "main.dart";
/** The name of the hidden lines before the reader's. */
export const SETUP = "setup.dart";

/** Where the compiler finds the document, and the libraries of a site. */
export const MAIN_URI = `file:///${MAIN}`;
export const PACKAGES = "/packages/";
/**
 * What the names of the packages that hold a program's files begin with (./engine/pack.ts). No other
 * package has a dot in its name: a site's `path` stands beside ours, and a program finds no `path`
 * that the editor does not know.
 */
export const OURS = "playground.";

const LIBRARY = `file://${PACKAGES}`;

/** Whether a file is the program's: the document, or one of a site's libraries. */
export const own = (uri: string): boolean =>
  uri === MAIN_URI || (uri.startsWith(LIBRARY) && !uri.startsWith(`${LIBRARY}${OURS}`));

/** A file and a line as text; lines count from 1, the first `hidden` of them not the reader's. */
export function place({ uri, line, column }: Omit<Call, "name">, hidden: number): string {
  const inSetup = uri === MAIN_URI && line !== undefined && line <= hidden;
  const file =
    uri === MAIN_URI
      ? inSetup
        ? SETUP
        : MAIN
      : uri.startsWith(LIBRARY)
        ? `package:${uri.slice(LIBRARY.length)}`
        : uri;
  if (line === undefined) return file;
  const own = uri === MAIN_URI && !inSetup ? line - hidden : line;
  return `${file}:${own}${column === undefined ? "" : `:${column}`}`;
}

/** The most calls of a trace that are written. */
const MOST = 40;

/** Calls as Dart writes a stack trace. Of a deep recursion the two ends say most. */
export function trace(calls: Call[], hidden: number): string {
  const lines = calls.map(
    ({ name, ...at }, i) => `${`#${i}`.padEnd(8)}${name} (${place(at, hidden)})\n`,
  );
  if (lines.length > MOST) lines.splice(MOST - 10, lines.length - MOST, "...\n");
  return lines.join("");
}

/** A message of the compiler (./engine/compiler.dart). */
export interface Message {
  severity: string;
  code?: string;
  message: string;
  uri?: string;
  /** Where it starts in the file, in UTF-16 units, or -1, and how long what it is about is. */
  offset?: number;
  length?: number;
  related?: Message[];
}

/** The position of an offset in a text. */
export function positionAt(text: string, offset: number): Position {
  const before = text.slice(0, offset);
  const line = before.split("\n").length - 1;
  return { line, character: before.length - (before.lastIndexOf("\n") + 1) };
}

const SEVERITIES: Record<string, 1 | 2 | 3> = { error: 1, internalProblem: 1, warning: 2, info: 3 };

/** What is said of a package that is not there. `packages` are those of the site. */
const missing = (packages: string[]): string =>
  packages.length === 0
    ? "A playground has no packages from pub.dev."
    : `The packages here are ${packages.join(", ")}.`;

/**
 * The compiler's messages as marks in the document, whose first `hidden` lines are not the
 * reader's.
 */
export function diagnostics(
  messages: Message[],
  text: string,
  hidden: number,
  packages: string[],
): Diagnostic[] {
  const first = { line: hidden, character: 0 };
  return messages.flatMap(({ severity, code, message, uri, offset = -1, length = 0, related }) => {
    const level = SEVERITIES[severity];
    // A package that is not there is told twice, and only the second has a place.
    if (level === undefined || code === "PackageNotFound") return [];
    const here = uri === MAIN_URI && offset >= 0;
    const note = /^Not found: 'package:/.test(message)
      ? [missing(packages)]
      : code === "DirectiveAfterDeclaration" && hidden > 0
        ? ["The hidden lines before this text count too."]
        : [];
    const range = here
      ? { start: positionAt(text, offset), end: positionAt(text, offset + length) }
      : { start: first, end: first };
    // What it says of another place, which has no mark of its own.
    const more = (related ?? []).map((other) => {
      const at = other.offset ?? -1;
      if (other.uri !== MAIN_URI || at < 0) return other.message;
      const { line, character } = positionAt(text, at);
      const there = place({ uri: other.uri, line: line + 1, column: character + 1 }, hidden);
      return `${there}: ${other.message}`;
    });
    const from = !here && uri !== undefined ? `${place({ uri }, hidden)}: ` : "";
    return [
      {
        range,
        severity: level,
        source: "dart",
        ...(code ? { code } : {}),
        message: [`${from}${message.trimEnd()}`, ...note, ...more].join("\n"),
      },
    ];
  });
}
