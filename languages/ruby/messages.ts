/**
 * What Ruby says about a program, as the editor needs it: the place of the exception that ended a
 * run, and the source line of each instruction in a bytecode listing. The program is the file
 * `main.rb`.
 */
import type { Range } from "@paidia/protocol";

export interface Located {
  range: Range;
  message: string;
}

/** The code of a line, without the spaces around it. */
function codeOf(lines: string[], line: number): Range {
  const text = lines[line] ?? "";
  const end = text.trimEnd().length;
  return {
    start: { line, character: Math.min(text.length - text.trimStart().length, end) },
    end: { line, character: end },
  };
}

/**
 * The exception ./run.rb wrote down: its line, the columns of the code at fault or -1 twice, and
 * its message.
 */
export function uncaught(report: string, program: string): Located | undefined {
  const [line, first, last, ...message] = report.split("\n");
  const at = Number(line) - 1;
  const lines = program.split("\n");
  if (!Number.isInteger(at) || at < 0 || at >= lines.length) return undefined;
  const [start, end] = [Number(first), Number(last)];
  return {
    range:
      start >= 0 && end > start
        ? { start: { line: at, character: start }, end: { line: at, character: end } }
        : codeOf(lines, at),
    message: message.join("\n"),
  };
}

/** For each instruction of a listing (its line, from 0), the source line it came from (from 0). */
export function instructionLines(listing: string): { line: number; source: number }[] {
  const found: { line: number; source: number }[] = [];
  let source: number | undefined;
  listing.split("\n").forEach((text, line) => {
    if (text.startsWith("== disasm")) source = undefined;
    if (!/^\d{4} /.test(text)) return;
    // Ruby names the line on the first instruction of each: `(   3)[Li]`.
    const named = /\( *(\d+)\)(?:\[\w+\])?$/.exec(text)?.[1];
    if (named !== undefined) source = Math.max(Number(named) - 1, 0);
    if (source !== undefined) found.push({ line, source });
  });
  return found;
}

/** Whether Ruby said that the program has a syntax error, and so did not run it. */
export const refused = (printed: string): boolean =>
  /^(?:main\.rb: )?main\.rb:\d+: syntax errors? found \(SyntaxError\)$/m.test(printed);

/**
 * What to say when the module stops instead of Ruby ending. Ruby's own `SystemStackError` covers
 * calls of methods written in Ruby; it does not see the stack of nested blocks.
 */
export const TOO_DEEP =
  "main.rb: stack level too deep: calls and blocks are nested deeper than the browser allows\n";
export const STOPPED = "main.rb: Ruby stopped: out of memory or stack\n";
