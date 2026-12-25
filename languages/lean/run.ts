/**
 * What the Lean package's Run shows, from Lean's messages: each command's output (`#eval`,
 * `#check`, `#print`, what a program printed) as text, in the document's order, and its
 * problems as diagnostics. A document that defines `main` is run too: in a hidden copy with
 * an `#eval` after it that gives `main` the reader's input and arguments, as `lean --run`
 * would. Pure, so that unit tests import it.
 */
import { MOST_RUN, within } from "../_remote/messages.ts";
import { endedWith } from "../ended.ts";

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

const INFORMATION = 3;

/**
 * The output and the problems of a checked document. Lean gives a command's output as
 * information (3), and warnings and errors as 2 and 1; hints (4) are the editor's.
 *
 * `firstLine` is where the reader's code starts, after the page's own lines, and `lines` how many
 * the document has: output of the page's lines is not shown, output of what follows the document
 * (tests, the run of `main`) is, and a problem in what follows is placed at the document's end,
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

/**
 * A Lean string literal of `text`: JSON's escapes, which are Lean's (`\n`, `\"`, `\\`,
 * `\uXXXX`) except `\b` and `\f`, which Lean writes `\x08` and `\x0c`.
 */
export const leanString = (text: string): string =>
  JSON.stringify(text).replace(/\\(.)/g, (sequence, c: string) =>
    c === "b" ? "\\x08" : c === "f" ? "\\x0c" : sequence,
  );

/**
 * What follows a document that defines `main`: `main` run with `stdin` as its standard input
 * and `argv` as its arguments, whichever of Lean's four types of `main` it has, its output an
 * `#eval`'s message. An exit code other than 0 is an error, as `lean --run` exits with it.
 * The names live in a namespace a program does not use.
 */
export function runner(stdin: string, argv: readonly string[]): string {
  return [
    "",
    "namespace «paidia».run",
    "class Main (α : Type) where",
    "  run : α → List String → IO UInt32",
    "instance : Main (IO Unit) := ⟨fun m _ => do m; pure 0⟩",
    "instance : Main (IO UInt32) := ⟨fun m _ => m⟩",
    "instance : Main (List String → IO Unit) := ⟨fun m a => do m a; pure 0⟩",
    "instance : Main (List String → IO UInt32) := ⟨fun m a => m a⟩",
    "end «paidia».run",
    "",
    "#eval show IO Unit from do",
    `  let input ← IO.mkRef ({ data := ${leanString(stdin)}.toUTF8 } : IO.FS.Stream.Buffer)`,
    "  let _ ← IO.setStdin (IO.FS.Stream.ofBuffer input)",
    `  let code ← «paidia».run.Main.run _root_.main [${argv.map(leanString).join(", ")}]`,
    `  if code ≠ 0 then throw (IO.userError s!"${endedWith("{code}")}")`,
    "",
  ].join("\n");
}

/** A document symbol, as Lean's `textDocument/documentSymbol` gives it (hierarchical). */
interface DocumentSymbol {
  name: string;
  kind?: number;
  children?: DocumentSymbol[];
}

/** LSP's `SymbolKind.Namespace`: Lean's `namespace`; a `section` is another kind. */
const NAMESPACE = 3;

/**
 * Whether the document defines `main` at the top level, from its symbols: a `def main` in a
 * section counts, one in a namespace is that namespace's.
 */
export function definesMain(symbols: unknown): boolean {
  if (!Array.isArray(symbols)) return false;
  return (symbols as DocumentSymbol[]).some(
    (s) =>
      s.name === "main" ||
      (s.kind !== NAMESPACE && s.children !== undefined && definesMain(s.children)),
  );
}

/** A run's text: the document, the page's tests after it and, for a program, its run. */
export const compose = (document: string, tests: string, run: string): string =>
  document +
  (tests === ""
    ? ""
    : `
${tests}
`) +
  run;
