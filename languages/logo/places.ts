/** An error's place, as a diagnostic and as text. */
import type { Diagnostic, Position } from "@paidia/worker";
import type { Failure } from "./interpreter.ts";
import type { Token } from "./tokens.ts";

/** The program's name in messages. */
const FILE = "main.logo";

export function position(text: string, offset: number): Position {
  const before = text.slice(0, offset).split("\n");
  return { line: before.length - 1, character: before.at(-1)?.length ?? 0 };
}

export const offsetOf = (text: string, { line, character }: Position): number =>
  text
    .split("\n")
    .slice(0, line)
    .reduce((sum, l) => sum + l.length + 1, 0) + character;

export const rangeOf = (text: string, { start, end }: Pick<Token, "start" | "end">) => ({
  start: position(text, start),
  end: position(text, end),
});

export function diagnostic({ message, at }: Failure, text: string): Diagnostic {
  return {
    range: rangeOf(text, at ?? { start: 0, end: 0 }),
    severity: 1,
    source: "logo",
    message,
  };
}

/**
 * The place and the message, then the program's calls that led there, a deep recursion's ends.
 * Lines count from the first the reader sees: `hidden` come before it.
 */
export function report({ message, at, calls }: Failure, text: string, hidden = 0): string {
  const place = (token: Token) => {
    const { line, character } = position(text, token.start);
    const seen = line >= hidden ? `${FILE}:${line - hidden + 1}` : `setup.logo:${line + 1}`;
    return `${seen}:${character + 1}`;
  };
  const lines = calls.map((c) => `  in ${text.slice(c.start, c.end)}, called at ${place(c)}`);
  if (lines.length > 12) lines.splice(8, lines.length - 11, "  …");
  return `${[at ? `${place(at)}: ${message}` : message, ...lines].join("\n")}\n`;
}
