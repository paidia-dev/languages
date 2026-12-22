/**
 * What the two workers of the Java package share beyond the compiler: the files a document
 * becomes, and javac's diagnostics as the protocol's.
 *
 * The document is one source file, `Main.java`, so that a compact source file (JEP 512: a `main`
 * without a class around it) is the class `Main`. Java names a file after its public class: a
 * document that declares `public class Primes` is the file `Primes.java` instead, which javac
 * asks for itself (`renamed`). Hidden and setup code are files of their own beside it: Java's
 * imports open a file, so they cannot be put before the document's text.
 */
import type { Diagnostic } from "@paidia/worker";

export const MAIN = "Main.java";

export interface SourceFile {
  path: string;
  text: string;
}

/** What `CompilerLib` reports for javac (`JavaDiagnostic`): offsets are UTF-16 units, -1 for none. */
export interface JavacDiagnostic {
  severity: string;
  fileName: string | null;
  message: string;
  startPosition: number;
  endPosition: number;
}

const ORIGIN = { line: 0, character: 0 };
/** The kinds the library names, as the protocol numbers them; its "other" is a note. */
const SEVERITY: Record<string, 1 | 2> = { error: 1, warning: 2 };

/** The document as the first file, each hidden text as one after it. */
export function sources(text: string, hidden: { text: string }[] = []): SourceFile[] {
  return [
    { path: MAIN, text },
    ...hidden.map((h, i) => ({ path: `Setup${i + 1}.java`, text: h.text })),
  ];
}

const PUBLIC_NAME =
  /^(?:class|interface|enum|record|@interface) \S+ is public, should be declared in a file named (\S+\.java)$/;

/** The files under the names javac asks for, or `undefined` when it asks for none. */
export function renamed(
  files: SourceFile[],
  diagnostics: JavacDiagnostic[],
): SourceFile[] | undefined {
  const names = new Map<string, string>();
  for (const d of diagnostics) {
    const name = PUBLIC_NAME.exec(d.message)?.[1];
    // The first public class names the file; a second one is the reader's error.
    if (d.fileName !== null && name !== undefined && !names.has(d.fileName))
      names.set(d.fileName, name);
  }
  if (names.size === 0) return undefined;
  const next = files.map((f) => ({ ...f, path: names.get(f.path) ?? f.path }));
  const taken = new Set(next.map((f) => f.path));
  return taken.size === next.length ? next : undefined;
}

/** Positions of UTF-16 offsets in `text`, whose lines end as Java's do (`\n`, `\r\n`, `\r`). */
export function positions(text: string): (offset: number) => { line: number; character: number } {
  const starts = [0];
  for (const { index, 0: end } of text.matchAll(/\r\n|\n|\r/g)) starts.push(index + end.length);
  return (offset) => {
    const at = Math.max(0, Math.min(offset, text.length));
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if ((starts[middle] as number) <= at) low = middle;
      else high = middle - 1;
    }
    return { line: low, character: at - (starts[low] as number) };
  };
}

/** The range from `start` to `end`, at least one character wide where the line has one. */
function rangeOf(text: string, start: number, end: number): Diagnostic["range"] {
  const at = positions(text);
  if (start < 0) return { start: ORIGIN, end: ORIGIN };
  const from = at(start);
  const to = at(Math.max(start, end));
  if (from.line !== to.line || from.character !== to.character) return { start: from, end: to };
  // An empty place (javac's "';' expected" is where the line's text ends): the character before.
  const wide = from.character > 0 ? at(start - 1) : from;
  return wide.line === from.line && wide.character < from.character
    ? { start: wide, end: from }
    : { start: from, end: at(start + 1).line === from.line ? at(start + 1) : from };
}

/** What javac says of a class or a package of Java's own library that is not in TeaVM's. */
const ABSENT =
  /^cannot find symbol\n\s*symbol:\s*class (\S+)\n\s*location: package (javax?\.\S+)$|^package (javax?\.\S+) does not exist$/;

/** javac's message; for a class that Java has and this playground may not, a sentence that says so. */
function explained(message: string): string {
  const found = ABSENT.exec(message);
  if (!found) return message;
  const [, name, inside, pkg] = found;
  const missing = pkg ?? `${inside}.${name}`;
  return `This playground does not have ${missing}: its class library is a part of Java's.`;
}

/** javac's diagnostics on `files`, whose first is the document `text`. */
export function documentDiagnostics(
  diagnostics: JavacDiagnostic[],
  files: SourceFile[],
): Diagnostic[] {
  const document = files[0] as SourceFile;
  return diagnostics.map((d) => {
    const inDocument = d.fileName === document.path;
    const message = explained(d.message);
    return {
      range: inDocument
        ? rangeOf(document.text, d.startPosition, d.endPosition)
        : { start: ORIGIN, end: ORIGIN },
      severity: SEVERITY[d.severity] ?? 3,
      source: "javac",
      message: inDocument || d.fileName === null ? message : `${d.fileName}: ${message}`,
    };
  });
}

/** The document's line (from 0) that a printed stack names first, `at Main.main(Main.java:3)`. */
export function stackLine(stack: string, path: string): number | undefined {
  for (const [, file, line] of stack.matchAll(/^\s+at .*\(([^():]+):(\d+)\)$/gm))
    if (file === path) return Number(line) - 1;
  return undefined;
}
