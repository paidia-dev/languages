/** What the workers of the JavaScript and TypeScript packages do differently (./execute.ts, ./check.ts). */
import type { Diagnostic, TextDocument } from "@paidia/worker";
import type { Import } from "./library.ts";

/** A text as JavaScript, its syntax errors, and where each of its places came from. */
export interface Transpiled {
  js: string;
  diagnostics: Diagnostic[];
  /** The source map, as JSON. */
  map: string | undefined;
}

export interface Language {
  /** What a mark at a runtime error names as its source. */
  id: "javascript" | "typescript";
  /** What the names of its files end with: `main.js`, `setup.js`, `tests.js`. */
  extension: ".js" | ".ts";
  /** `file` is the name of a file beside the program, or nothing for the program. */
  transpile(code: string, file?: string): Transpiled;
  importsOf(js: string): Import[];
  /** The type errors of a program without syntax errors, with those of the files beside it. */
  typeErrors?(document: TextDocument): Promise<Diagnostic[]>;
}

/** What a compiler wrote, without its last line: the name of a map that is no file here. */
export const withoutMap = (js: string): string => js.replace(/\/\/# sourceMappingURL=.*\n?$/, "");

export const isError = ({ severity }: Diagnostic): boolean => severity === 1;
