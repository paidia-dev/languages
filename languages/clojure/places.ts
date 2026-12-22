/** Places and names in a Clojure text: what the editor marks, and what stands at the cursor. */
import type { Diagnostic, Position } from "@paidia/worker";
import { FILE, type Thrown } from "./engine.ts";

/** What ends a name, as Clojure's reader has it. */
const END = /[\s,()[\]{}"\\;@^`~]/;

/** The end of the name that starts at a character, or of the one bracket there. */
function endOf(line: string, start: number): number {
  let end = start;
  while (end < line.length && !END.test(line[end] ?? "")) end++;
  return Math.max(end, Math.min(start + 1, line.length));
}

/**
 * The error at the name it is about. SCI places an unknown name at the form around it; here at
 * the first such name in that form.
 */
function atName(error: Thrown, text: string): Thrown {
  const name = /^Unable to resolve symbol: (\S+)$/.exec(error.message)?.[1];
  if (!name || !error.line || (error.file ?? FILE) !== FILE) return error;
  const lines = text.split("\n");
  for (let line = error.line - 1; line < lines.length; line++) {
    const from = line === error.line - 1 ? (error.column ?? 1) - 1 : 0;
    for (const found of (lines[line] ?? "").matchAll(
      /"(?:[^"\\]|\\.)*"?|;.*|[^\s,()[\]{}"\\;@^`~]+/g,
    ))
      if (found.index >= from && found[0].replace(/^#?'/, "") === name)
        return { ...error, line: line + 1, column: found.index + 1 };
  }
  return error;
}

/**
 * What is marked for an error: the name there, or, of a list, its first name, which says better
 * what is meant than the parenthesis.
 */
export function diagnostic(thrown: Thrown, text: string): Diagnostic {
  const error = atName(thrown, text);
  const own = error.file === undefined || error.file === null || error.file === FILE;
  const line = own ? (error.line ?? 1) - 1 : 0;
  const source = text.split("\n")[line] ?? "";
  const start = own ? Math.min((error.column ?? 1) - 1, source.length) : 0;
  const inside = /^\(\s*/.exec(source.slice(start))?.[0].length ?? 0;
  return {
    range: {
      start: { line, character: start },
      end: { line, character: endOf(source, start + inside) },
    },
    severity: 1,
    source: "sci",
    message: error.message,
  };
}

/** The error as text: its place and message, the data of an `ex-info`, the calls it came through. */
export function report(thrown: Thrown, text: string): string {
  const error = atName(thrown, text);
  const place = error.line ? `${error.file ?? FILE}:${error.line}:${error.column ?? 1}: ` : "";
  const lines = [`${place}${error.message}`];
  if (error.data) lines.push(error.data);
  // For each call SCI gives its place and then that of the function's definition, left out here.
  const source = text.split("\n");
  const calls = error.calls
    .filter(
      (c) => c.file !== FILE || !source[c.line - 1]?.slice((c.column ?? 1) - 1).startsWith("(def"),
    )
    .map((c) => `  at ${c.name} (${c.file}:${c.line}:${c.column})`);
  // One call is the place itself. Of a deep recursion the ends say most.
  if (calls.length > 12) calls.splice(8, calls.length - 11, "  …");
  if (calls.length > 1) lines.push(...calls);
  return `${lines.join("\n")}\n`;
}

/** The name that ends at or holds a place; none in a string, a comment or a character. */
export function nameAt(
  text: string,
  position: Position,
): { name: string; start: number; end: number } | null {
  const offset =
    text
      .split("\n")
      .slice(0, position.line)
      .reduce((sum, l) => sum + l.length + 1, 0) + position.character;
  const tokens =
    /"(?:[^"\\]|\\[\s\S])*"?|;.*|\\(?:\w+|[\s\S])|#?'|#_|[^\s,()[\]{}"\\;@^`~]+|[\s\S]/g;
  for (const found of text.matchAll(tokens)) {
    const start = found.index;
    const end = start + found[0].length;
    if (start > offset) return null;
    if (end < offset || END.test(found[0][0] ?? "") || /^#?'$|^#_$/.test(found[0])) continue;
    const from = position.character - (offset - start);
    return { name: found[0], start: from, end: from + found[0].length };
  }
  return null;
}
