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
  /** The paths imported, each once, in order. */
  imports: string[];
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

  const imports = new Set<string>();
  /** One import: a name or a dot, perhaps, and the path. */
  const spec = (): boolean => {
    if (!token(".")) name();
    take(SPACE);
    const path = take(TEXT);
    if (path) imports.add(path[1] ?? path[2] ?? "");
    return path !== null;
  };
  const head: FileHead = { name: name() === "package" ? name() : "", imports: [] };
  while (head.name !== "" && name() === "import") {
    if (!token("(")) {
      if (!spec()) break;
      continue;
    }
    while (!token(")")) if (!spec()) return { ...head, imports: [...imports] };
  }
  return { ...head, imports: [...imports] };
}
