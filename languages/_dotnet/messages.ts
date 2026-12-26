/** What is said of a program that failed: .NET's exception as the editor needs it, and the runtime's end. */
import type { Range } from "@paidia/protocol";
import type { Diagnostic } from "@paidia/worker";

/** What .NET exits with when it aborts: 128 and SIGABRT's number. */
export const ABORTED = 134;

/** The runtime's memory grows to 2 GB; one that failed near that had no more. */
const FULL = 1.8 * 2 ** 30;

export const OUT_OF_MEMORY =
  "Out of memory. A page can give .NET 2 GB in all, for its own needs too.\n";
export const TOO_DEEP =
  "Stack overflow. A page gives .NET 1 MB of stack: some 10,000 nested calls of a small method.\n";

/** The frames shown of a stack that overflowed. */
const FRAMES = 10;

/** A warning of the compiler on standard error, as `dotnet` prints it: with the reader's lines from 1. */
export function warningLine({ range, code, message }: Diagnostic, firstLine: number): string {
  const place = `${range.start.line - firstLine + 1},${range.start.character + 1}`;
  return `(${place}): warning ${code === undefined ? "" : `${code}: `}${message}\n`;
}

/** What to say when the runtime itself stopped, with its last words and the bytes of memory it had. */
export function died(error: unknown, words: string, memory: number): string {
  if (memory > FULL) return OUT_OF_MEMORY;
  if (words.includes("StackOverflowException")) return TOO_DEEP + frames(words);
  if (error instanceof RangeError || /call stack|recursion/i.test(String(error))) return TOO_DEEP;
  const why = words || (error instanceof Error && error.message) || "it does not say why";
  return `The .NET runtime stopped: ${why.trim()}\n`;
}

/** The innermost frames of a trace the runtime printed, which has no lines of the source. */
function frames(words: string): string {
  const all = words
    .split("\n")
    .filter((line) => line.startsWith("at "))
    .map((line) => `   ${line.replace(/ \[0x[0-9a-f]+\] in <.*$/, "").replace(" (", "(")}\n`);
  return `${all.slice(0, FRAMES).join("")}${all.length > FRAMES ? "   ...\n" : ""}`;
}

export interface Located {
  range: Range;
  severity: 1;
  message: string;
}

/**
 * The exception no part of a program caught: its message, at the innermost line of the document in
 * its trace. The trace counts the reader's lines from their first, `firstLine` in the document.
 */
export function uncaught(errors: string, text: string, firstLine: number): Located | undefined {
  const at = errors.lastIndexOf("Unhandled exception. ");
  if (at < 0) return undefined;
  const said = errors.slice(at + "Unhandled exception. ".length);
  const trace = said.search(/^ {3}at /m);
  if (trace < 0) return undefined;
  const place = /^ {3}at .* in Program\.(?:cs|fs):line (\d+)$/m.exec(said.slice(trace));
  if (!place) return undefined;
  const line = Number(place[1]) - 1 + firstLine;
  const code = text.split("\n")[line]?.trimEnd();
  if (code === undefined) return undefined;
  return {
    range: {
      start: { line, character: code.length - code.trimStart().length },
      end: { line, character: code.length },
    },
    severity: 1,
    message: said.slice(0, trace).trimEnd(),
  };
}
