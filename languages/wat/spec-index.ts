/**
 * The instructions of the WebAssembly standard, read from the sources of its
 * own document: the table `index-instructions.py` prints (name, opcode, type
 * and edition of each) and the names its LaTeX macros stand for (`macros.def`).
 */

export interface Instruction {
  name: string;
  /** What follows the name in the text, such as `x memarg`. */
  immediates: string;
  /** The bytes that encode it, in hexadecimal. */
  opcode: string;
  /** `[i32 i32] -> [i32]`; none for `else` and `end`. */
  type?: string;
  /** The edition of the standard that brought it: 1, 2 or 3. */
  since: number;
}

/** What each macro of the document prints as, in plain text. */
export function readMacros(text: string): Map<string, string> {
  const macros = new Map<string, string>();
  for (const line of text.split("\n")) {
    const found = /^\.\. \|(\w+)\| mathdef:: (.*)$/.exec(line);
    if (!found) continue;
    // `\xref{file}{anchor}{\K{name}}`: a link, whose text is its last part.
    const body = /^\\xref\{[^}]*\}\{[^}]*\}\{(.*)\}$/.exec(found[2] ?? "")?.[1] ?? found[2] ?? "";
    macros.set(found[1] ?? "", body);
  }
  return macros;
}

/** An underscore of a name, while `_` still means a subscript. */
const UNDERSCORE = "\u0001";

/** LaTeX to plain text: macros by name, `~` a space, the font commands gone. */
export function plain(latex: string, macros: Map<string, string>): string {
  let text = latex;
  for (let depth = 0; depth < 8 && /\\[A-Za-z]/.test(text); depth++)
    text = text
      .replace(/\\to\b/g, "->")
      // A macro first: `\LOAD\K{8}` is the macro `LOAD` and an `8`.
      .replace(/\\([A-Za-z][A-Za-z0-9]*)/g, (whole, name: string) => macros.get(name) ?? whole)
      .replace(/\\_/g, UNDERSCORE)
      .replace(/\\ast\b/g, "*")
      .replace(/\\setminus\b/g, " without ")
      .replace(/\\(?:script)+style\s*/g, "")
      .replace(/\\kern[-\d.]+(?:em|ex)/g, "")
      .replace(/\\(?:K|X|mathsf|mathit|hex|text)\{((?:[^{}]|\{[^{}]*\})*)\}/g, "$1");
  return text
    .replace(/~+/g, " ")
    .replace(/[_^{}]/g, "")
    .replaceAll(UNDERSCORE, "_")
    .replace(/\s+/g, " ")
    .trim();
}

export function readIndex(index: string, macros: Map<string, string>): Instruction[] {
  const found = new Map<string, Instruction>();
  for (const line of index.split("\n")) {
    const row = /^ {4}Instruction\((\d)\.\d, r'([^']*)', r'([^']*)'(?:, r(['"])(\[.*?)\4,)?/.exec(
      line,
    );
    if (!row) continue;
    const [name = "", ...immediates] = plain(row[2] ?? "", macros).split(" ");
    // The names with two rows (`select`, `ref.test`) differ in their immediates.
    if (found.has(name)) continue;
    found.set(name, {
      name,
      immediates: immediates.join(" "),
      opcode: plain(row[3] ?? "", macros),
      ...(row[5] ? { type: plain(row[5], macros).replace(/\bat\d?\b/g, "address") } : {}),
      since: Number(row[1]),
    });
  }
  return [...found.values()];
}
