/**
 * What the toplevel's phrases become on the protocol (the framework's docs/protocol.md §5):
 * the items of `run`, the verdicts of `check`, and the diagnostics of both.
 * The toplevel itself (toplevel.ml) reports each phrase as a plain object;
 * this turns the reports into items, with LSP positions.
 */
import type { Item, Range } from "@paidia/protocol";

/** A phrase as toplevel.ml reports it. Lines count from 1, columns from 0 in UTF-8 bytes. */
export interface PhraseReport {
  part: "setup" | "code" | "tests";
  printed: string;
  stdout: string;
  stderr: string;
  /** It compiled and ran without an exception. */
  ok: boolean;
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
}

/** A phrase or a check about to run, as toplevel.ml reports it (lines as in `PhraseReport`). */
export type StartReport =
  | {
      part: "setup" | "code" | "tests";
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
    setup: string,
    code: string,
    tests: string | null,
    onPhrase: (phrase: PhraseReport) => void,
    options: {
      session?: string;
      structure: boolean;
      firstLine: number;
      onStart: (start: StartReport) => void;
    },
  ): { verdicts: Verdict[] | null };
  /** Drops the environment of a session, or of every one. */
  forget(session?: string): void;
}

/**
 * What a reader calls the step that begins (`playground/progress`, D57), the
 * lines counted from the reader's code: `firstLine` hidden lines come before it.
 */
export function stepName(start: StartReport): string {
  if (start.part === "check") return `the check "${start.name}"`;
  if (start.part === "setup") return `the phrase at line ${start.line} of the setup`;
  if (start.part === "tests") return `the phrase at line ${start.line} of the tests`;
  return start.line >= 1 ? `the phrase at line ${start.line}` : "a phrase of the prelude or setup";
}

export interface LspDiagnostic {
  range: Range;
  severity: 1 | 2 | 3 | 4;
  source: string;
  message: string;
}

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

const WHOLE: Range = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };

/** What went wrong in a phrase, in the toplevel's words, or undefined. */
export function problem(phrase: PhraseReport): string | undefined {
  const error = phrase.diagnostics.find((d) => d.kind === "error");
  if (error) return error.message;
  if (!phrase.ok) return phrase.printed.trim() || "the phrase failed";
  return undefined;
}

export interface Executed {
  status: "ok" | "error";
  /** Printed answers and output, in order (`run` only). */
  items: Item[];
  diagnostics: LspDiagnostic[];
  verdicts: Verdict[] | null;
}

/**
 * Runs `text` after the context's `prelude` and `setup` files, in the environment of
 * `session` or in a fresh one, and (for a check) the `tests` files after it. `onItems` gets
 * each phrase's items as it ends. `language` names the grammar of the
 * printed answers and the source of the diagnostics. With `structure`, each
 * part runs as the structures of a compiled file, not phrase by phrase.
 * `firstLine` is how many lines of `text` come before the reader's code: the
 * toplevel counts its own line numbers from it, and the ranges are put back
 * to the document's lines. `onStep` hears each phrase, and each check, as it begins.
 */
export function execute(
  toplevel: Toplevel,
  text: string,
  context: readonly { name: string; text: string; role: "prelude" | "setup" | "tests" }[],
  mode: "run" | "check",
  onItems: (items: Item[]) => void,
  language = "ocaml",
  structure = false,
  hooks: { session?: string; firstLine?: number; onStep?: (name: string) => void } = {},
): Executed {
  const firstLine = hooks.firstLine ?? 0;
  const lines = text.split("\n");
  const setup = context
    .filter((c) => c.role !== "tests")
    .map((c) => c.text)
    .join("\n");
  const tests = context
    .filter((c) => c.role === "tests")
    .map((c) => c.text)
    .join("\n");
  const all: Item[] = [];
  const diagnostics: LspDiagnostic[] = [];
  let failed = false;

  const { verdicts } = toplevel.run(
    setup,
    text,
    mode === "check" ? tests : null,
    (phrase) => {
      if (phrase.part === "tests") return;
      if (phrase.part === "setup") {
        const why = problem(phrase);
        if (why !== undefined) {
          failed = true;
          diagnostics.push({
            range: WHOLE,
            severity: 1,
            source: language,
            message: `In the prelude or setup: ${why}`,
          });
        }
        return;
      }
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
          message: d.message,
        });
      }
      if (!phrase.ok) {
        failed = true;
        if (!phrase.diagnostics.some((d) => d.kind === "error"))
          diagnostics.push({
            range,
            severity: 1,
            source: language,
            message: phrase.printed.trim() || "the phrase failed",
          });
      }
      if (mode !== "run") return;
      const items: Item[] = [];
      if (phrase.stdout)
        items.push({ kind: "text/x-ansi", data: { stream: "stdout", text: phrase.stdout } });
      if (phrase.stderr)
        items.push({ kind: "text/x-ansi", data: { stream: "stderr", text: phrase.stderr } });
      const answer = phrase.printed.replace(/\n+$/, "");
      if (answer)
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
      ...(hooks.session === undefined ? {} : { session: hooks.session }),
      structure,
      firstLine,
      onStart: (start) => hooks.onStep?.(stepName(start)),
    },
  );
  return { status: failed ? "error" : "ok", items: all, diagnostics, verdicts };
}
