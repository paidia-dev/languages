/** Places in the reader's text, between Erlang's (from 1) and the protocol's (from 0). */
import type { ContextFile } from "@paidia/worker";
import type { Program } from "./machine.ts";

/** The program's name to the compiler, so in its messages and stack traces. */
export const FILE = "main.erl";

export const lines = (text: string): string[] => text.split(/\r\n?|\n/);

/**
 * A document's two parts: the reader's code starts at line `first` (from 0), after what its page
 * put before it. Each counts its lines from its own start.
 */
export function program(document: string, first: number): Program {
  if (first === 0) return { text: document };
  const all = lines(document);
  return { hidden: all.slice(0, first).join("\n"), text: all.slice(first).join("\n") };
}

/** A character that a name goes on with. */
const NAME = /^[\p{L}\p{N}_@]+/u;

/**
 * What the compiler points at: it gives a line and a column, counted in characters, or the
 * line alone (column 0), or neither. The word there, or one character, or the line.
 */
export function range(text: string, line: number, column: number) {
  const all = lines(text);
  const at = Math.min(Math.max(line, 1), all.length) - 1;
  const content = all[at] ?? "";
  if (line < 1 || column < 1) {
    const start = line < 1 ? 0 : content.length - content.trimStart().length;
    const end = line < 1 ? 0 : content.trimEnd().length;
    return { start: { line: at, character: start }, end: { line: at, character: end } };
  }
  const start = Array.from(content)
    .slice(0, column - 1)
    .join("").length;
  const rest = content.slice(start);
  const word = NAME.exec(rest)?.[0] ?? Array.from(rest)[0] ?? "";
  return {
    start: { line: at, character: start },
    end: { line: at, character: start + word.length },
  };
}

/** The modules a page gives beside the program, each compiled and loaded before it. */
export function setupFiles(context: ContextFile[]): { text: string; file: string }[] {
  return context
    .filter((c) => c.role === "prelude" || c.role === "setup")
    .map((c, index) => {
      const module = /^\s*-module\(\s*([a-z][\w@]*)\s*\)/m.exec(c.text)?.[1];
      return { text: c.text, file: `${module ?? `setup${index + 1}`}.erl` };
    });
}
