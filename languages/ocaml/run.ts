/**
 * What the toplevel's phrases become on the protocol (the framework's docs/protocol.md §5):
 * the items of `run`, the verdicts of `check`, and the diagnostics of both.
 * The toplevel itself (toplevel.ml) reports each phrase as a plain object;
 * this turns the reports into items, with LSP positions.
 */
import type { Item, Range } from "@paidia/protocol";
import type { TextDocument } from "@paidia/worker";
import { endedWith } from "../ended.ts";

/** A phrase as toplevel.ml reports it. Lines count from 1, columns from 0 in UTF-8 bytes. */
export interface PhraseReport {
  part: "code" | "tests";
  printed: string;
  stdout: string;
  stderr: string;
  /** It compiled and ran without an exception. */
  ok: boolean;
  /** The status, if the program ended itself in this phrase. */
  exited?: number;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  diagnostics: {
    kind: "error" | "warning" | "alert";
    message: string;
    line?: number;
    column?: number;
    endLine?: number;
    endColumn?: number;
  }[];
}

export interface Verdict {
  name: string;
  passed: boolean;
  detail: string;
  /** What was expected and what came, for a comparison. */
  expected?: string;
  got?: string;
}

/** A phrase or a check about to run, as toplevel.ml reports it (lines as in `PhraseReport`). */
export type StartReport =
  | {
      part: "code" | "tests";
      line: number;
      column: number;
      endLine: number;
      endColumn: number;
    }
  | { part: "check"; name: string };

/** The toplevel the worker loaded (toplevel.ml's `playgroundOcaml`). */
export interface Toplevel {
  /** The package's id, if it is not "ocaml". */
  language?: string;
  run(
    code: string,
    tests: string | null,
    onPhrase: (phrase: PhraseReport) => void,
    options: {
      session?: string;
      structure: boolean;
      firstLine: number;
      /** Begins the standard input, and gives `Sys.argv`. */
      given: () => string[];
      onStart: (start: StartReport) => void;
      /** The status of the first `exit` since the last call. */
      exited: () => number | undefined;
      /** Whether there was one. */
      stopped: () => boolean;
    },
  ): { verdicts: Verdict[] | null };
  /** Drops the environment of a session, or of every one. */
  forget(session?: string): void;
  /** Takes what the phrase that runs has written so far, which its report then leaves out. */
  written(): Written;
}

type Written = Pick<PhraseReport, "stdout" | "stderr">;

/** What a program wrote, as items. */
export const writtenItems = (written: Written): Item[] =>
  (["stdout", "stderr"] as const)
    .filter((stream) => written[stream])
    .map((stream) => ({ kind: "text/x-ansi", data: { stream, text: written[stream] } }));

/**
 * What a reader calls the step that begins (`playground/progress`, D57), the
 * lines counted from the reader's code: `firstLine` hidden lines come before it.
 */
export function stepName(start: StartReport): string {
  if (start.part === "check") return `the check "${start.name}"`;
  if (start.part === "tests") return `the phrase at line ${start.line} of the tests`;
  return start.line >= 1 ? `the phrase at line ${start.line}` : "a phrase of the prelude or setup";
}

export interface LspDiagnostic {
  range: Range;
  severity: 1 | 2 | 3 | 4;
  source: string;
  message: string;
}

/** What `Sys.argv.(0)` says, as for `ocaml main.ml`. */
export const PROGRAM = "main.ml";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** The LSP position (UTF-16 units) of a compiler position (line from 1, column in UTF-8 bytes). */
export function lspPosition(
  lines: readonly string[],
  line: number,
  column: number,
): { line: number; character: number } {
  const index = Math.min(Math.max(line - 1, 0), Math.max(lines.length - 1, 0));
  const text = lines[index] ?? "";
  const bytes = encoder.encode(text);
  return {
    line: index,
    character: decoder.decode(bytes.subarray(0, Math.max(column, 0))).length,
  };
}

export function lspRange(
  lines: readonly string[],
  at: { line: number; column: number; endLine: number; endColumn: number },
): Range {
  return {
    start: lspPosition(lines, at.line, at.column),
    end: lspPosition(lines, at.endLine, at.endColumn),
  };
}

const ERROR = "Error: ";

/**
 * A message of the compiler, as Merlin has it in the editor. The page says "Error" itself, so the word goes, and
 * with it the columns by which the compiler indents the lines below it. A hint may stand less deep there: such lines
 * lose what they share. A warning's number is enough without its name.
 */
export function worded(message: string): string {
  if (!message.startsWith(ERROR))
    return message.replace(/^((?:W|Error \(w)arning \d+) \[[a-z0-9-]+\]/, "$1");
  const [first = "", ...rest] = message.slice(ERROR.length).split("\n");
  const depth = (line: string) => line.search(/\S|$/);
  const isOwn = (line: string) => depth(line) >= ERROR.length;
  const others = Math.min(...rest.filter((line) => line.trim() && !isOwn(line)).map(depth));
  return [first, ...rest.map((line) => line.slice(isOwn(line) ? ERROR.length : others))].join("\n");
}

export interface Executed {
  status: "ok" | "error";
  /** Printed answers and output, in order (`run` only). */
  items: Item[];
  diagnostics: LspDiagnostic[];
  verdicts: Verdict[] | null;
}

export interface ExecuteOptions {
  /** A page's tests: the document is checked with them, and nothing is printed. */
  tests?: string;
  /** The session whose environment the run shares; without one it has a fresh environment. */
  session?: string;
  /** The grammar of the printed answers, and the source of the diagnostics (default `ocaml`). */
  language?: string;
  /** Each part runs as the structures of a compiled file, not phrase by phrase. */
  structure?: boolean;
  /** Begins the standard input, and gives the arguments, the program's name first. */
  given?: () => string[];
  /** Gets each phrase's items as it ends. */
  onItems?: (items: Item[]) => void;
  /** Hears each phrase, and each check, as it begins. */
  onStep?: (name: string) => void;
  /** The status of the first `exit` since the last call. */
  exited?: () => number | undefined;
  /** Whether there was one. */
  stopped?: () => boolean;
}

/**
 * Runs a document. The toplevel counts its own line numbers from the reader's first line,
 * `firstLine`, and the ranges are put back to the document's lines.
 */
export function execute(
  toplevel: Toplevel,
  { text, firstLine }: Pick<TextDocument, "text" | "firstLine">,
  {
    tests,
    session,
    language = "ocaml",
    structure = false,
    given = () => [PROGRAM],
    onItems = () => {},
    onStep = () => {},
    exited = () => undefined,
    stopped = () => false,
  }: ExecuteOptions = {},
): Executed {
  const lines = text.split("\n");
  const all: Item[] = [];
  const diagnostics: LspDiagnostic[] = [];
  let failed = false;

  const { verdicts } = toplevel.run(
    text,
    tests ?? null,
    (phrase) => {
      if (phrase.part === "tests") return;
      // The toplevel's lines count from the reader's code; the range is the document's.
      const inDocument = <T extends { line: number; endLine: number }>(at: T): T => ({
        ...at,
        line: at.line + firstLine,
        endLine: at.endLine + firstLine,
      });
      const range = lspRange(lines, inDocument(phrase));
      for (const d of phrase.diagnostics) {
        diagnostics.push({
          range:
            d.line === undefined ? range : lspRange(lines, inDocument(d as Required<typeof d>)),
          severity: d.kind === "error" ? 1 : 2,
          source: language,
          message: worded(d.message),
        });
      }
      if (!phrase.ok) {
        failed = true;
        if (!phrase.diagnostics.some((d) => d.kind === "error"))
          diagnostics.push({
            range,
            severity: 1,
            source: language,
            message:
              phrase.exited === undefined
                ? phrase.printed.trim() || phrase.stderr.trim() || "the phrase failed"
                : endedWith(phrase.exited),
          });
      }
      if (tests !== undefined) return;
      const items = writtenItems(phrase);
      const answer = phrase.printed.replace(/\n+$/, "");
      // Not what the page's hidden lines define, which nobody asked for.
      if (answer && phrase.endLine >= 1)
        items.push({
          kind: "application/vnd.playground.code+json",
          data: { language, text: answer },
          source: range,
        });
      if (items.length > 0) {
        all.push(...items);
        onItems(items);
      }
    },
    {
      ...(session === undefined ? {} : { session }),
      structure,
      firstLine,
      given,
      onStart: (start) => onStep(stepName(start)),
      exited,
      stopped,
    },
  );
  return { status: failed ? "error" : "ok", items: all, diagnostics, verdicts };
}
