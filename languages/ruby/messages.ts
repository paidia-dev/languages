/**
 * What Ruby says about a program, as the editor needs it: the place of the exception that ended a
 * run, the place of a syntax error, and the source line of each instruction in a bytecode listing.
 * The program is the file `main.rb`.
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

/**
 * The first syntax error Ruby printed: `main.rb: main.rb:7: syntax errors found (SyntaxError)`, then the
 * code, each line at fault marked `>` with its errors under it:
 *
 *     > 1 | def greet(name)
 *         | ^~~ expected an `end` to close the `def` statement
 */
export function syntaxError(printed: string, program: string): Located | undefined {
  const found = /^(?:main\.rb: )?main\.rb:(\d+): (syntax errors? found) \(SyntaxError\)$/m.exec(
    printed,
  );
  if (!found) return undefined;
  const lines = program.split("\n");
  let line = Math.min(Number(found[1]), lines.length) - 1;
  for (const text of printed.slice(found.index).split("\n")) {
    const numbered = /^> *(\d+) \| /.exec(text)?.[1];
    if (numbered !== undefined) line = Number(numbered) - 1;
    const error = /^ *\| ( *)(\^~*) (.*)$/.exec(text);
    if (!error) continue;
    const [, before = "", marked = "", message = ""] = error;
    // Ruby counts columns as a terminal shows them: only for plain ASCII are they the editor's.
    const plain = /^[ -~]*$/.test(lines[line] ?? "");
    const at = (character: number) => ({ line, character });
    return {
      range: plain
        ? { start: at(before.length), end: at(before.length + marked.length) }
        : codeOf(lines, line),
      message,
    };
  }
  return { range: codeOf(lines, line), message: found[2] ?? "syntax error" };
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

/**
 * What to say when the module stops instead of Ruby ending: the browser's stack, or a buffer that
 * Ruby's WebAssembly build saves its stack in, is full. Ruby's own `SystemStackError` covers calls
 * of methods written in Ruby; it does not see these.
 */
export const TOO_DEEP =
  "main.rb: stack level too deep: calls and blocks are nested deeper than the browser allows\n";
