/**
 * Reading what Koka's compiler says: its result line, and each error or
 * warning as a diagnostic. Pure, so that the unit tests need no compiler.
 */

/** A message of the compiler. Lines and columns count from 1; line 0 means no position. */
export interface Message {
  line: number;
  column: number;
  /** The last line and column of the span, when the compiler gave one. */
  endLine?: number;
  endColumn?: number;
  severity: "error" | "warning";
  message: string;
}

const ASCII =
  "NUL SOH STX ETX EOT ENQ ACK BEL BS HT LF VT FF CR SO SI DLE DC1 DC2 DC3 DC4 NAK SYN ETB CAN EM SUB ESC FS GS RS US SP".split(
    " ",
  );
const SIMPLE: Record<string, string> = {
  a: "\x07",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
  v: "\v",
  "\\": "\\",
  '"': '"',
  "'": "'",
  "&": "",
};

/** The string literal starting at `start` as Haskell's `show` writes it, and where it ends. */
export function haskellString(text: string, start: number): [string, number] {
  let out = "";
  let i = start + 1;
  while (text[i] !== '"') {
    if (i >= text.length) throw new Error("an unterminated string");
    if (text[i] !== "\\") {
      out += text[i++];
      continue;
    }
    i++;
    const c = text[i] ?? "";
    const simple = SIMPLE[c];
    if (simple !== undefined) {
      out += simple;
      i++;
    } else if (c === "^") {
      out += String.fromCharCode(text.charCodeAt(i + 1) - 64);
      i += 2;
    } else if (/[0-9]/.test(c)) {
      const digits = /^[0-9]+/.exec(text.slice(i))?.[0] ?? "";
      out += String.fromCodePoint(Number(digits));
      i += digits.length;
    } else if (c === "x" || c === "o") {
      const digits = (c === "x" ? /^[0-9a-fA-F]+/ : /^[0-7]+/).exec(text.slice(i + 1))?.[0] ?? "";
      out += String.fromCodePoint(Number.parseInt(digits, c === "x" ? 16 : 8));
      i += 1 + digits.length;
    } else if (text.startsWith("DEL", i)) {
      out += "\x7f";
      i += 3;
    } else {
      // The longest name first: SOH before SO.
      const name = ASCII.filter((n) => text.startsWith(n, i)).sort(
        (a, b) => b.length - a.length,
      )[0];
      if (name === undefined) throw new Error(`bad escape \\${c}`);
      out += String.fromCharCode(name === "SP" ? 32 : ASCII.indexOf(name));
      i += name.length;
    }
  }
  return [out, i + 1];
}

/**
 * The compiler's result line, `{"success": true}` or `{"success": false,
 * "errors": [...]}`, the errors as Haskell shows a list of strings.
 */
export function parseResult(line: string): { success: boolean; errors: string[] } {
  const success = /^\{"success": true/.test(line);
  const errors: string[] = [];
  const marker = '"errors": [';
  const at = line.indexOf(marker);
  if (at >= 0) {
    let i = at + marker.length;
    while (line[i] === '"') {
      const [message, next] = haskellString(line, i);
      errors.push(message);
      i = line[next] === "," ? next + 1 : next;
    }
  }
  return { success, errors };
}

/**
 * A compiler message, `file(line,col): kind error: text` (or with a span
 * `(line,col-col2)` or `(l1,c1)-(l2,c2)`), as a Message. A message about
 * another file, or with no position, gets line 0.
 */
const POSITION = /^(.*?)\((\d+),\s*(\d+)(?:-(\d+))?\)(?:-\((\d+),\s*(\d+)\))?:\s*/;
export function toMessage(text: string, file: string): Message {
  const match = POSITION.exec(text);
  const words = match ? text.slice(match[0].length) : text;
  const severity = /^[\w ]*warning\b/.test(words) ? "warning" : "error";
  // The diagnostic says itself that it is a warning.
  const body = words.replace(/^warning: /, "");
  if (!match || match[1] !== file) return { line: 0, column: 0, severity, message: text };
  const [, , line, column, sameLineEnd, endLine, endColumn] = match;
  const message: Message = { line: Number(line), column: Number(column), severity, message: body };
  if (endLine !== undefined && endColumn !== undefined) {
    message.endLine = Number(endLine);
    message.endColumn = Number(endColumn);
  } else if (sameLineEnd !== undefined) {
    message.endLine = Number(line);
    message.endColumn = Number(sameLineEnd);
  }
  return message;
}

/** Where the compiler looked for a module that is not there: the package's own directories. */
export const SEARCH_PATH = /\n *search path:[\s\S]*$/;

/**
 * The program with its `module` declaration, if any, blanked out: the
 * compiler takes the program as module `main` (/@virtual/main.kk), and a
 * declared name would not match the file's. Blanks keep lines and columns.
 */
export function withoutModule(code: string): string {
  const blank = (s: string) => s.replace(/[^\n]/g, " ");
  const stripped = code.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, blank);
  const match = /^\s*module\s+[a-z][\w/-]*/.exec(stripped);
  return match ? blank(code.slice(0, match[0].length)) + code.slice(match[0].length) : code;
}
