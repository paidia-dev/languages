/**
 * What ShellCheck finds, from its JSON (`-f json1`) to the protocol's diagnostics. Its positions
 * count from 1, in code points; the protocol's from 0, in UTF-16.
 */
import type { Range } from "@paidia/protocol";
import type { Diagnostic, Position } from "@paidia/worker";

export interface Edit {
  range: Range;
  newText: string;
}

export interface Finding extends Diagnostic {
  code: string;
  /** What ShellCheck would change, if it offers it. */
  fix?: Edit[];
}

interface Place {
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
}

interface Comment extends Place {
  level: "error" | "warning" | "info" | "style";
  code: number;
  message: string;
  fix: { replacements: (Place & { replacement: string })[] } | null;
}

const SEVERITY = { error: 1, warning: 2, info: 3, style: 4 } as const;

/** A ShellCheck column of `line` (from 1, in code points) as a UTF-16 one from 0. */
export function utf16(line: string, column: number): number {
  let units = 0;
  let points = 1;
  for (const char of line) {
    if (points++ >= column) break;
    units += char.length;
  }
  return units;
}

/**
 * What to mark for a point, as ShellCheck gives for each syntax error: the word there or, at the
 * end of a line, the last word before.
 */
export function marked(lines: string[], { line, character }: Position): Range {
  const word = /^(?:\w+|\S)/u.exec(lines[line]?.slice(character) ?? "")?.[0];
  if (word)
    return { start: { line, character }, end: { line, character: character + word.length } };
  for (let at = line; at >= 0; at--) {
    const before = (at === line ? lines[at]?.slice(0, character) : lines[at])?.trimEnd() ?? "";
    const last = /(?:\w+|\S)$/u.exec(before);
    if (last)
      return {
        start: { line: at, character: last.index },
        end: { line: at, character: before.length },
      };
  }
  return { start: { line, character }, end: { line, character } };
}

/** ShellCheck's JSON as findings in `text`. */
export function findings(text: string, json: string): Finding[] {
  const lines = text.split("\n");
  const at = (line: number, column: number): Position =>
    line > lines.length
      ? { line: lines.length - 1, character: lines.at(-1)?.length ?? 0 }
      : { line: line - 1, character: utf16(lines[line - 1] ?? "", column) };
  const range = (p: Place): Range => ({
    start: at(p.line, p.column),
    end: at(p.endLine, p.endColumn),
  });
  const { comments } = JSON.parse(json) as { comments: Comment[] };
  return comments.map((c) => ({
    range:
      c.line === c.endLine && c.column === c.endColumn
        ? marked(lines, at(c.line, c.column))
        : range(c),
    severity: SEVERITY[c.level],
    source: "shellcheck",
    code: `SC${c.code}`,
    message: c.message,
    ...(c.fix
      ? {
          fix: c.fix.replacements.map((r) => ({ range: range(r), newText: r.replacement })),
        }
      : {}),
  }));
}
