/**
 * The reader's text as Zig reads it, one file: the document, which may start with hidden lines, and
 * the page's tests. Zig has no `#line`, so the places in its messages
 * are counted back to the document's here.
 */
import type { Position, Range } from "@paidia/protocol";
import type { ProduceContext } from "@paidia/worker";

/** What Zig calls the reader's code. */
export const MAIN = "main.zig";
const LINE_BREAK = /\r\n|\r|\n/;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** A file beside the code: what `@import("shapes.zig")` and `@embedFile("data.txt")` name. */
export interface Beside {
  name: string;
  text: string;
}

export class Source {
  /** The whole text, for the compiler. */
  readonly text: string;
  readonly files: readonly Beside[];
  readonly #lines: string[];
  /** The document's line where the reader's code starts. */
  readonly firstLine: number;

  constructor(
    document: string,
    {
      firstLine = 0,
      tests = "",
      files = [],
    }: { firstLine?: number; tests?: string; files?: readonly Beside[] } = {},
  ) {
    this.#lines = document.split(LINE_BREAK);
    this.firstLine = firstLine;
    this.text = tests === "" ? document : `${document}\n${tests}`;
    this.files = files;
  }

  line(line: number): string {
    return this.#lines[line] ?? "";
  }

  /** The document's place of a line and column of the text, in bytes, both from 1. */
  position(line: number, column: number): Position | undefined {
    const own = this.#lines[line - 1];
    if (own === undefined) return undefined;
    const bytes = encoder.encode(own).subarray(0, column - 1);
    return { line: line - 1, character: decoder.decode(bytes).length };
  }

  /** The same for `length` bytes from there. */
  range(line: number, column: number, length: number): Range | undefined {
    const start = this.position(line, column);
    const end = this.position(line, column + length);
    return start && end && { start, end };
  }

  /** How a message names a line of the text: the reader's lines count from 1. */
  place(line: number): { file: string; line: number } {
    if (line <= this.firstLine) return { file: "hidden lines", line };
    if (line <= this.#lines.length) return { file: MAIN, line: line - this.firstLine };
    return { file: "tests", line: line - this.#lines.length };
  }

  /** Where the code names the file `path`, or else where the reader's code starts. */
  naming(path: string): Range {
    for (let at = this.firstLine; at < this.#lines.length; at++) {
      const character = this.line(at).indexOf(`"${path}"`);
      if (character >= 0)
        return {
          start: { line: at, character },
          end: { line: at, character: character + path.length + 2 },
        };
    }
    const start = { line: this.firstLine, character: 0 };
    return { start, end: start };
  }

  /** Whether a file beside the code has that name. */
  has(path: string): boolean {
    return this.files.some((file) => file.name === path);
  }

  /** Whether the program has a `main`, and whether it has tests: what Zig is asked to build. */
  get parts(): { main: boolean; tests: boolean } {
    // Outside of comments and texts; a text over several lines starts each with `\\`.
    const code = this.text.replace(/\/\/.*|\\\\.*|"(?:\\.|[^"\\\n])*"/g, (part) =>
      part.startsWith('"') ? '""' : "",
    );
    return {
      main: /^\s*pub\s+(?:inline\s+)?(?:fn|const|var)\s+main\b/m.test(code),
      tests: /(?:^|[;}\s])test\s*(?:""|[A-Za-z_]\w*|@"[^"]*")?\s*\{/.test(code),
    };
  }
}

/** The document of an output. */
export const producedOf = ({ document, tests = "" }: ProduceContext): Source =>
  new Source(document.text, { firstLine: document.firstLine, tests, files: document.files });
