/**
 * The import declarations of a Go file: which packages of the library a program needs is asked
 * before the compiler runs (./toolchain.ts), and of the `go` command by the language server
 * (./go-command.ts). They come first in a file, after its package clause; what is wrong in them is
 * the compiler's to say, so the scan stops at the first token it does not expect.
 */

/** White space, comments, and the semicolons a line break stands for. */
const SPACE = /(?:[\s;\uFEFF]|\/\/.*|\/\*[\s\S]*?\*\/)*/y;
const NAME = /[\p{L}_][\p{L}\p{Nd}_]*/uy;
const TEXT = /"((?:[^"\\\n]|\\.)*)"|`([^`]*)`/y;

export interface FileHead {
  /** The package's name; empty without a package clause. */
  name: string;
  /** Where the name starts in the text. */
  at: number;
  /** The paths imported, in order, each with where it first is in the text. */
  imports: Map<string, number>;
}

/** Whether only the library itself may import a package of it. */
export const isInternal = (path: string): boolean => /(^|\/)(internal|vendor)(\/|$)/.test(path);

/** The line and the column, from 0, of a place in a text. */
export function lineOf(text: string, at: number): { line: number; character: number } {
  const lines = text.slice(0, at).split("\n");
  return { line: lines.length - 1, character: lines.at(-1)?.length ?? 0 };
}

export function fileHead(text: string): FileHead {
  let at = 0;
  const take = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = at;
    const found = pattern.exec(text);
    if (found) at = pattern.lastIndex;
    return found;
  };
  const token = (character: string): boolean => {
    take(SPACE);
    if (text[at] !== character) return false;
    at++;
    return true;
  };
  const name = (): string => {
    take(SPACE);
    return take(NAME)?.[0] ?? "";
  };

  const imports = new Map<string, number>();
  /** One import: a name or a dot, perhaps, and the path. */
  const spec = (): boolean => {
    if (!token(".")) name();
    take(SPACE);
    const start = at;
    const path = take(TEXT);
    const named = path?.[1] ?? path?.[2] ?? "";
    if (path && !imports.has(named)) imports.set(named, start);
    return path !== null;
  };
  const own = name() === "package" ? name() : "";
  const head: FileHead = { name: own, at: at - own.length, imports };
  while (head.name !== "" && name() === "import") {
    if (!token("(")) {
      if (!spec()) break;
      continue;
    }
    while (!token(")")) if (!spec()) return head;
  }
  return head;
}
