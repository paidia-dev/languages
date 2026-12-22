/**
 * What the two workers of the Java package share beyond the compiler: the files a document
 * becomes, and javac's diagnostics as the protocol's.
 *
 * The document is one source file, `Main.java`, so that a compact source file (JEP 512: a `main`
 * without a class around it) is the class `Main`. Java names a file after its public class: a
 * document that declares `public class Primes` is the file `Primes.java` instead, which javac
 * asks for itself (`renamed`). The document may begin with the page's own lines, hidden from the
 * reader (`firstLine`, the framework's docs/protocol.md §5.2): a line that a text names counts
 * from the reader's first, and is `Hidden.java`'s when it is one of the page's. Code that a host
 * gives beside the document (`context`) is a file of its own.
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
  // An empty place where a text ends (javac's "';' expected"): the character before. Else the one
  // that stands there, as where a literal begins that is not one.
  const back = from.character > 0 && !/\S/.test(text.charAt(start));
  if (back) return { start: { ...from, character: from.character - 1 }, end: from };
  const next = at(start + 1);
  return { start: from, end: next.line === from.line ? next : from };
}

/**
 * What javac and TeaVM say of a class or a package of Java's own library that is not in TeaVM's,
 * and of a method that TeaVM's library calls and does not have.
 */
const ABSENT =
  /^cannot find symbol\n\s*symbol:\s*class (\S+)\n\s*location: package (javax?\.\S+)$|^package (javax?\.\S+) does not exist$|^(?:Class|Method|Field) (javax?\.[^\s(]+)\S* was not found$/;

/** What javac says of a method or a field that a class does not have; the last is the class. */
const UNKNOWN =
  /^cannot find symbol\n\s*symbol:\s*(?:method|variable) .+\n\s*location: (?:(?:class|interface|enum) |variable \S+ of type )(\w+)(?:<.*>)?$/;

/**
 * Such a message as a sentence that says what this playground lacks, and any other as it is. A
 * method or a field that a class of Java's library lacks here looks like a misspelt one, so what
 * javac says is kept and the sentence follows it; a class of the program's own, in `files`, has all.
 */
export function explained(message: string, files: SourceFile[] = []): string {
  const found = ABSENT.exec(message);
  const type = UNKNOWN.exec(message)?.[1];
  const own = new RegExp(`\\b(?:class|interface|enum|record)\\s+${type}\\b`);
  if (type && !files.some(({ path, text }) => path === `${type}.java` || own.test(text)))
    return `${message}\nOr this playground lacks it: its ${type} is a part of Java's.`;
  if (!found) return message;
  const [, name, inside, pkg, linked] = found;
  const missing = linked ?? pkg ?? `${inside}.${name}`;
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
    const message = explained(d.message, files);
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

/** A line of a file, from 1, as a text shows it. */
export interface Place {
  file: string;
  line: number;
}

/** A line of the compiled files as a text shows it: `document` begins with `firstLine` lines. */
export function shown(place: Place, document: string, firstLine: number): Place {
  if (place.file !== document) return place;
  return place.line > firstLine
    ? { file: document, line: place.line - firstLine }
    : { file: "Hidden.java", line: place.line };
}

/** The document's line (from 0) that a printed stack names first, `at Main.main(Main.java:3)`. */
export function stackLine(stack: string, document: string, firstLine: number): number | undefined {
  for (const [, file, line] of stack.matchAll(/^\s+at .*\(([^():]+):(\d+)\)$/gm))
    if (file === document) return Number(line) - 1 + firstLine;
  return undefined;
}
