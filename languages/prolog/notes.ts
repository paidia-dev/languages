/** What SWI-Prolog says of a program while it loads (runner.pl, `note/1`), as the editor's diagnostics. */
import type { Diagnostic } from "@paidia/worker";
import { fromOffset, type Range } from "./positions.ts";

export interface Note {
  severity: "error" | "warning";
  code: string;
  message: string;
  /** The file it is about, without its directory; empty if none. */
  file: string;
  from: number;
  to: number;
  names: string[];
}

/** The diagnostics of a note on the text of these lines. */
export function fromNote(lines: string[], note: Note): Diagnostic[] {
  const severity = note.severity === "error" ? 1 : 2;
  const start = fromOffset(lines, note.from);
  const first = start.line;
  const lineText = lines[first] ?? "";
  const make = (r: Range, message: string): Diagnostic => ({
    range: r,
    severity,
    message,
    source: "swipl",
    code: note.code,
  });
  // The message without its location, which the editor shows by itself.
  const text = note.message.replace(/^main\.pl:\d+:(?:\d+:)?\s*/, "");

  if (note.code === "singletons" && note.names.length > 0) {
    const out: Diagnostic[] = [];
    for (const name of note.names) {
      const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])${name}(?![\\p{L}\\p{N}_])`, "u");
      const last = fromOffset(lines, note.to).line;
      for (let line = first; line <= last; line++) {
        const found = pattern.exec(lines[line] ?? "");
        if (!found) continue;
        out.push(
          make(
            {
              start: { line, character: found.index },
              end: { line, character: found.index + name.length },
            },
            `Singleton variable ${name}: it is used once. Write _${name} or _ if that is meant.`,
          ),
        );
        break;
      }
    }
    if (out.length > 0) return out;
  }
  if (note.code === "syntax") {
    const token = /^(?:[\p{L}\p{N}_]+|\s+|.)/u.exec(lineText.slice(start.character))?.[0] ?? "";
    const width = Math.max(1, token.trim().length === 0 ? 1 : token.length);
    const character = Math.min(start.character, Math.max(0, lineText.length - 1));
    return [
      make(
        { start: { line: first, character }, end: { line: first, character: character + width } },
        text,
      ),
    ];
  }
  // The clause's first atom: the predicate a warning is about.
  const head = /^\s*([\p{L}_][\p{L}\p{N}_]*)/u.exec(lineText);
  if (head && note.code !== "other") {
    const character = lineText.indexOf(head[1] as string, start.character);
    return [
      make(
        {
          start: { line: first, character },
          end: { line: first, character: character + (head[1] as string).length },
        },
        text,
      ),
    ];
  }
  return [make({ start, end: { line: first, character: lineText.length } }, text)];
}
