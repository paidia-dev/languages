/**
 * GHC's messages. With `-fdiagnostics-as-json` GHC prints each diagnostic as
 * one JSON object on a line of stderr:
 *
 *   {"version":"1.1","ghcVersion":"…","span":{"file":"…","start":{"line":3,
 *    "column":8},"end":{"line":3,"column":13}},"severity":"Error","code":83865,
 *    "message":["…"],"hints":[],"reason":null,"rendered":"…"}
 *
 * Lines and columns count from 1; a span's end column is one past its last
 * character. GHC counts a column in code points, and advances a tab to the
 * next multiple of 8; LSP counts UTF-16 units (`toCharacter`, `toColumn`).
 */
import type { Diagnostic } from "@paidia/worker";

export interface GhcDiagnostic {
  severity: "error" | "warning";
  /** The file it is about. */
  file?: string;
  /** Absent for a message without a position (a missing `main`). */
  span?: { startLine: number; startColumn: number; endLine: number; endColumn: number };
  code?: number;
  message: string;
  /** GHC's own rendering, as it prints it (`ghc -c`), untrimmed. */
  rendered?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function position(value: unknown): [number, number] | undefined {
  if (!isRecord(value)) return undefined;
  const { line, column } = value;
  return typeof line === "number" && typeof column === "number" ? [line, column] : undefined;
}

/** The next column (from 0) after the code point `c` at column `column`: a tab goes to the next multiple of 8. */
function advance(column: number, c: string): number {
  return c === "\t" ? (Math.floor(column / 8) + 1) * 8 : column + 1;
}

/** The UTF-16 offset in `line` of GHC's column (from 0); past the line's end, the column's excess is added. */
export function toCharacter(line: string, column: number): number {
  let at = 0;
  let col = 0;
  for (const c of line) {
    if (col >= column) return at;
    col = advance(col, c);
    at += c.length;
  }
  return at + Math.max(0, column - col);
}

/** GHC's column (from 0) of the UTF-16 offset `character` in `line`. */
export function toColumn(line: string, character: number): number {
  let col = 0;
  let at = 0;
  for (const c of line) {
    if (at >= character) return col;
    col = advance(col, c);
    at += c.length;
  }
  return col + Math.max(0, character - at);
}

/** The diagnostic a stderr line carries, or undefined for any other line. */
export function lineMessage(line: string): GhcDiagnostic | undefined {
  if (!line.startsWith('{"version"')) return undefined;
  let json: unknown;
  try {
    json = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (!isRecord(json) || typeof json["severity"] !== "string") return undefined;
  const severity = json["severity"] === "Error" ? "error" : "warning";
  const rendered = json["rendered"];
  const parts = json["message"];
  const message =
    typeof rendered === "string"
      ? rendered
      : Array.isArray(parts)
        ? parts.map(String).join("\n")
        : String(parts ?? "");
  const result: GhcDiagnostic = { severity, message: message.trim() };
  if (typeof rendered === "string") result.rendered = rendered;
  if (typeof json["code"] === "number") result.code = json["code"];
  const span = json["span"];
  if (isRecord(span)) {
    const start = position(span["start"]);
    const end = position(span["end"]);
    if (typeof span["file"] === "string") result.file = span["file"];
    if (start && end)
      result.span = {
        startLine: start[0],
        startColumn: start[1],
        endLine: end[0],
        endColumn: end[1],
      };
  }
  return result;
}

/**
 * What GHC puts before its message: `file:line:col: error: [code] [flag]`, the place also a span
 * (`3:1-7`, `(3,1)-(4,7)`) or `<no location info>`. A message of one line follows on the same line.
 */
const HEAD =
  /^(?:\S+?:(?:\d+:\d+(?:-\d+)?|\(\d+,\d+\)-\(\d+,\d+\))|<[^>\n]*>): (?:error|warning):(?: \[(?:GHC-\d+|-W[^\]\n]*)\])*[ \t]*\n?/;

/** GHC's rendering without its head, and without the bullet before the first paragraph. */
function body(message: string): string {
  const head = HEAD.exec(message)?.[0];
  const text = head ? message.slice(head.length).replace(/^ {4}/gm, "").trim() : message;
  return text.replace(/^• /, "");
}

/** GHC's diagnostics as LSP's, in a document of `text`. */
export function diagnosticsOf(messages: GhcDiagnostic[], text: string): Diagnostic[] {
  const lines = text.split("\n");
  return messages.map((m) => {
    const severity: 1 | 2 = m.severity === "error" ? 1 : 2;
    const common = {
      severity,
      source: "ghc",
      message: body(m.message),
      ...(m.code === undefined ? {} : { code: `GHC-${m.code}` }),
    };
    if (m.span === undefined)
      return {
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
        ...common,
      };
    const startLine = Math.max(0, m.span.startLine - 1);
    const startCharacter = toCharacter(lines[startLine] ?? "", Math.max(0, m.span.startColumn - 1));
    let endLine = Math.max(startLine, m.span.endLine - 1);
    let endCharacter = toCharacter(lines[endLine] ?? "", Math.max(0, m.span.endColumn - 1));
    // An empty span marks the rest of its word, or the line's end.
    if (endLine === startLine && endCharacter <= startCharacter) {
      const rest = /^[\w'.]+|^./.exec((lines[startLine] ?? "").slice(startCharacter));
      endCharacter = startCharacter + (rest?.[0].length ?? 0);
    }
    if (endLine >= lines.length) endLine = Math.max(0, lines.length - 1);
    return {
      range: {
        start: { line: startLine, character: startCharacter },
        end: { line: endLine, character: endCharacter },
      },
      ...common,
    };
  });
}

/**
 * What the program said on stderr. GHC runs the program inside its own
 * process, so an exception that the program does not catch comes out as GHC's
 * panic report; keep the exception's own text.
 */
export function programError(text: string): string {
  const panic =
    /^panic! \(the 'impossible' happened\)\n {2}GHC version [^\n]*:\n\t([\s\S]*?)\n*Please report this as a GHC bug:[^\n]*\n*$/.exec(
      text,
    );
  return panic?.[1] === undefined ? text : panic[1].trim();
}
