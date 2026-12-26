/**
 * What the two workers of the Java package share beyond the compiler: the files a document
 * becomes, and javac's diagnostics as the protocol's.
 *
 * The document is one source file, `Main.java`, so that a compact source file (JEP 512: a `main`
 * without a class around it) is the class `Main`. Java names a file after its public class: a
 * document that declares `public class Primes` is the file `Primes.java` instead, which javac
 * asks for itself (`renamed`). The document may begin with the page's own lines, hidden from the
 * reader (`document.firstLine`): a line that a text names counts
 * from the reader's first, and is `Hidden.java`'s when it is one of the page's.
 *
 * The `.java` files beside the code are further files of the program. What javac says of one is told where
 * the document names the class that the file is called after.
 */
import type { Diagnostic, TextDocument } from "@paidia/worker";
import { escaped, inFile, type Mistake } from "../beside.ts";
import type { Visible } from "../class-names.ts";
import { MISSING } from "./missing.ts";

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

/** The files of a program: the document, and those beside it that are Java's. */
export const sources = (text: string, beside: TextDocument["files"] = []): SourceFile[] => [
  { path: MAIN, text },
  ...beside
    .filter(({ name }) => name.endsWith(".java") && name !== MAIN)
    .map(({ name, text }) => ({ path: name, text })),
];

/** What javac and the program name a file by. */
const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** Errors in the file `path` as one, where the document names its class. */
export function inSource(
  document: TextDocument,
  path: string,
  mistakes: readonly Mistake[],
  source: string,
): Diagnostic {
  const naming = new RegExp(`\\b${escaped(baseName(path).replace(/\.java$/, ""))}\\b`);
  return inFile(document, path, naming, mistakes, source, NO_CODE);
}

/** Comments, and what stands between quotes, also before the second is typed: no code. */
export const NO_CODE =
  /\/\/.*|\/\*[\s\S]*?(?:\*\/|$)|"""(?:\\[\s\S]|[\s\S])*?"""|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'/g;

/**
 * Whether a file ends as a declaration does, in `;` or `}`. What ends in another way (`@Deprecated`, `int x = 1`)
 * is completed by what comes after it.
 */
export const isWhole = (text: string): boolean =>
  !/[^;}\s]\s*$/.test(text.replace(NO_CODE, (none) => (none.startsWith("/") ? " " : ".")));

const MODIFIERS =
  /^(?:@[\w.]+(?:\s*\([\s\S]*?\))?\s*|(?:public|private|protected|static|final|abstract|sealed|non-sealed|strictfp)\s+)*/;

/** The declarations a file consists of, without its comments, and where each starts and ends. */
export function declarations(text: string): { said: string; start: number; end: number }[] {
  const code = text.replace(NO_CODE, (none) => none.replace(/[^\n]/g, " "));
  const found: { said: string; start: number; end: number }[] = [];
  let depth = 0;
  let from = 0;
  for (const { 0: token, index } of code.matchAll(/[{}();]/g)) {
    if (token === "{" || token === "(") depth++;
    else if (token === "}" || token === ")") depth--;
    if (depth > 0 || token === ")") continue;
    const end = index + 1;
    const said = code.slice(from, end);
    found.push({ said: said.trim(), start: end - said.trimStart().length, end });
    from = end;
  }
  return found;
}

/** What a program sees of the class library: in a compact source file all of `java.base` (JEP 512). */
export const VISIBLE: Visible = {
  noCode: NO_CODE,
  packages: (text) =>
    isCompact(text) || /^\s*import\s+module\s+java\.base\s*;/m.test(text)
      ? [
          "java.lang",
          "java.util",
          "java.util.function",
          "java.util.stream",
          "java.io",
          "java.math",
          "java.net",
          "java.nio",
          "java.nio.charset",
          "java.nio.file",
          "java.text",
          "java.time",
          "java.time.chrono",
          "java.time.format",
          "java.time.temporal",
          "java.util.concurrent",
          "java.util.concurrent.atomic",
          "java.util.random",
          "java.util.regex",
          "java.util.zip",
        ]
      : ["java.lang"],
  nested: false,
  importing: (name) => `import ${name};`,
};

/** Whether a file is a compact source file: a method or a field stands outside of any class. */
export const isCompact = (text: string): boolean =>
  declarations(text).some(
    ({ said }) =>
      !/^(?:;|(?:import|package)\s|(?:class|interface|enum|record|@interface)\s)/.test(
        said.replace(MODIFIERS, ""),
      ),
  );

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

/**
 * What javac says of a method, a field or a class that a type does not have; the last is the type, with its
 * package or the class around it where the plain name would not tell.
 */
const UNKNOWN =
  /^cannot find symbol\n\s*symbol:\s*(?:method|variable|class) .+\n\s*location: (?:(?:class|interface|enum) |variable \S+ of type )([\w.$]+)(?:<.*>)?$/;

/** What it says of a class that it does not find by its name alone: `Name` is one, or stands before a dot. */
const UNNAMED = /^cannot find symbol\n\s*symbol:\s*(?:class|variable) (\w+)\n/;

/**
 * The package of a class that Java has, this playground does not, and one of the files names without its
 * package: a class of `java.lang`, one that an import covers, or any in a compact source file, which
 * imports all of `java.base` by itself.
 */
function packageOf(name: string, files: SourceFile[]): string | undefined {
  return Object.keys(MISSING).find((pkg) => {
    if (!MISSING[pkg]?.split(/\s+/).includes(name)) return false;
    const imported = new RegExp(
      `\\bimport\\s+(?:module\\s+java\\.base|${pkg.replaceAll(".", "\\.")}\\.(?:\\*|${name}))\\s*;`,
    );
    return pkg === "java.lang" || files.some(({ text }) => imported.test(text) || isCompact(text));
  });
}

/**
 * Such a message as a sentence that says what this playground lacks, and any other as it is. A
 * method, a field or a class that a class of Java's library lacks here looks like a misspelt one, so what
 * javac says is kept and the sentence follows it; a class of the program's own, in `files`, has all.
 */
export function explained(message: string, files: SourceFile[] = []): string {
  const type = UNKNOWN.exec(message)?.[1];
  const name = type?.slice(type.lastIndexOf(".") + 1);
  const own = new RegExp(`\\b(?:class|interface|enum|record)\\s+${name}\\b`);
  // A name of one letter is a type variable's.
  if (
    type &&
    !/^[A-Z]\d?$/.test(type) &&
    !files.some(({ path, text }) => path === `${name}.java` || own.test(text))
  )
    return `${message}\nOr this playground lacks it: its ${type} is a part of Java's.`;
  const unnamed = UNNAMED.exec(message)?.[1];
  const [, simple = unnamed, inside = unnamed && packageOf(unnamed, files), pkg, linked] =
    ABSENT.exec(message) ?? [];
  const missing = linked ?? pkg ?? (inside && `${inside}.${simple}`);
  if (missing === undefined) return message;
  return `This playground does not have ${missing}: its class library is a part of Java's.`;
}

/** javac's diagnostics on `files`, whose first is the `document`; of the others their errors alone. */
export function documentDiagnostics(
  diagnostics: JavacDiagnostic[],
  files: SourceFile[],
  document: TextDocument,
): Diagnostic[] {
  const path = files[0]?.path;
  const found: Diagnostic[] = [];
  const mistakes = new Map<string, Mistake[]>();
  for (const d of diagnostics) {
    const message = explained(d.message, files);
    const file = d.fileName === path ? undefined : files.find((f) => f.path === d.fileName);
    if (file === undefined)
      found.push({
        range: rangeOf(document.text, d.fileName === path ? d.startPosition : -1, d.endPosition),
        severity: SEVERITY[d.severity] ?? 3,
        source: "javac",
        message,
      });
    else if (d.severity === "error") {
      const line = d.startPosition < 0 ? undefined : positions(file.text)(d.startPosition).line + 1;
      mistakes.set(file.path, [...(mistakes.get(file.path) ?? []), { line, message }]);
    }
  }
  for (const [file, wrong] of mistakes) found.push(inSource(document, file, wrong, "javac"));
  return found;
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

/** The package that a file says it is of; empty for the unnamed one. */
const packageIn = (text: string): string =>
  /^package\s+([^;]*?)\s*;$/.exec(declarations(text)[0]?.said ?? "")?.[1] ?? "";

/**
 * `shapes/Round.java:3: ` for a stack that comes from a file beside the document, else nothing. A stack has
 * the last part of the name alone: of two files with the same one, the package of the class tells which.
 */
export function stackFile(stack: string, document: string, files: readonly SourceFile[]): string {
  for (const [, call = "", file, line] of stack.matchAll(/^\s+at (.*)\(([^():]+):(\d+)\)$/gm)) {
    if (file === document) return "";
    const named = files.filter(({ path }) => baseName(path) === file);
    if (named.length === 0) continue;
    // Without the class and the method.
    const inside = call.split(".").slice(0, -2).join(".");
    const [one, other] =
      named.length === 1 ? named : named.filter(({ text }) => packageIn(text) === inside);
    return `${one && !other ? one.path : file}:${line}: `;
  }
  return "";
}
