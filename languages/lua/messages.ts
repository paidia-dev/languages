/**
 * Lua's messages as the editor and the output need them: the line and the
 * range an error names, a traceback without the package's own frames, and a
 * bytecode listing without addresses. The chunk is named `main.lua`
 * (playground.c), so every message about the program starts `main.lua:LINE:`.
 */
import type { Range } from "@paidia/protocol";

export const CHUNK = "main.lua";

export interface Located {
  /** 0-based, as the protocol counts. */
  line: number;
  /** The message without its `main.lua:LINE:` prefix. */
  message: string;
}

/**
 * The line and text of an error message, or `undefined` if it names no line of the program. An
 * error inside a library is at the line of the program that led there. Of a module that is not
 * found, the message keeps its last line: what there is.
 */
export function locate(message: string): Located | undefined {
  const [said = "", trace = ""] = message.split("\nstack traceback:\n");
  const lines = said.split("\n");
  const [first = ""] = lines;
  const whole = first.endsWith(" not found:") ? `${first} ${(lines.at(-1) ?? "").trim()}` : first;
  const found = /^main\.lua:(\d+): (.*)$/.exec(whole);
  const line = found?.[1] ?? /^\tmain\.lua:(\d+): in /m.exec(trace)?.[1];
  if (line === undefined) return undefined;
  return { line: Math.max(Number(line) - 1, 0), message: found?.[2] ?? whole };
}

/**
 * The range of a syntax error. Lua names the line and, after `near`, the
 * token it stopped at, not the column: the token's place if it occurs once on
 * the line, else the line's code. At the end of the text (`near <eof>`) the
 * last line's code.
 */
export function syntaxRange(text: string, located: Located): Range {
  const lines = text.split(LINE_BREAK);
  let line = Math.min(located.line, lines.length - 1);
  // The end of the text is on a blank line, if the text ends with a newline.
  if (located.message.endsWith("near <eof>"))
    while (line > 0 && (lines[line] ?? "").trim() === "") line--;
  const source = lines[line] ?? "";
  const start = source.length - source.trimStart().length;
  const end = source.trimEnd().length;
  const whole = (): Range => ({
    start: { line, character: Math.min(start, end) },
    end: { line, character: end },
  });
  const near = /near '(.*)'$/.exec(located.message)?.[1];
  if (near === undefined || near === "") return whole();
  const first = source.indexOf(near);
  if (first < 0 || source.indexOf(near, first + 1) >= 0) return whole();
  return {
    start: { line, character: first },
    end: { line, character: first + near.length },
  };
}

/** Lua's line breaks: `\n`, `\r`, and the pairs `\r\n` and `\n\r`, each one break. */
export const LINE_BREAK = /\r\n|\n\r|\r|\n/;

/**
 * A message with the lines of the context files taken out of its line
 * numbers. The run puts `offset` lines of context in front of the program
 * (run.ts), so Lua counts from there: `main.lua:7:` is line `7 - offset` of
 * the program, and a line within the context is `context:N:`. Only what Lua
 * itself wrote is changed: an error message a program builds by hand keeps
 * Lua's numbers.
 */
export function programLines(message: string, offset: number): string {
  if (offset === 0) return message;
  return message.replace(/main\.lua:(\d+):/g, (_, n: string) =>
    Number(n) > offset ? `${CHUNK}:${Number(n) - offset}:` : `context:${n}:`,
  );
}

/**
 * An error message with Lua's traceback, tidied: the package's own frames
 * (`prelude`), the `error` call they make, and the closing `[C]: in ?` of the
 * host are not the program's.
 */
export function tidyTraceback(message: string): string {
  const lines = message.split("\n");
  const kept = lines.filter((line, i) => {
    if (/^\tprelude:/.test(line)) return false;
    return !(/^\t\[C\]: in .*'error'$/.test(line) && /^\tprelude:/.test(lines[i + 1] ?? ""));
  });
  while (kept.at(-1) === "\t[C]: in ?") kept.pop();
  return kept.join("\n");
}

export interface Listing {
  /** The listing, header lines without addresses. */
  text: string;
  /** For each instruction line of `text` (0-based), the source line it came from (0-based). */
  lines: { line: number; source: number }[];
}

/**
 * `luac -l -l`'s listing with its addresses removed (`at 0x…`, `for 0x…`),
 * and which source line each instruction line belongs to (the `[N]`).
 */
export function tidyListing(raw: string): Listing {
  const text = raw
    .replace(/ (?:at|for) 0x[0-9a-f]+/g, "")
    .replace(/\n+$/, "")
    .replace(/^\n+/, "");
  const lines: Listing["lines"] = [];
  text.split("\n").forEach((line, index) => {
    const found = /^\t\d+\t\[(\d+)\]\t/.exec(line);
    if (found) lines.push({ line: index, source: Math.max(Number(found[1]) - 1, 0) });
  });
  return { text, lines };
}
