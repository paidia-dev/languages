/**
 * The reader's text as Zig reads it, one file: what a host puts first, the document, which may start
 * with hidden lines, and the tests of an exercise. Zig has no `#line`, so the places in its messages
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
  /** How many lines come before the document. */
  readonly #before: number;
  /** The document's line where the reader's code starts. */
  readonly firstLine: number;

  constructor(
    document: string,
    {
      firstLine = 0,
      before = "",
      after = "",
      files = [],
    }: { firstLine?: number; before?: string; after?: string; files?: readonly Beside[] } = {},
  ) {
    this.#lines = document.split(LINE_BREAK);
    this.firstLine = firstLine;
    this.#before = before === "" ? 0 : before.split(LINE_BREAK).length;
    this.text = [
      ...(before === "" ? [] : [before]),
      document,
      ...(after === "" ? [] : [after]),
    ].join("\n");
    this.files = files;
  }

  line(line: number): string {
    return this.#lines[line] ?? "";
  }

  /** The document's line of a line of the whole text, both from 0; undefined outside it. */
  #own(line: number): number | undefined {
    const own = line - this.#before;
    return own >= 0 && own < this.#lines.length ? own : undefined;
  }

  /** The document's place of a line and column of the text, in bytes, both from 1. */
  position(line: number, column: number): Position | undefined {
    const own = this.#own(line - 1);
    if (own === undefined) return undefined;
    const bytes = encoder.encode(this.line(own)).subarray(0, column - 1);
    return { line: own, character: decoder.decode(bytes).length };
  }

  /** The same for `length` bytes from there. */
  range(line: number, column: number, length: number): Range | undefined {
    const start = this.position(line, column);
    const end = this.position(line, column + length);
    return start && end && { start, end };
  }

  /** How a message names a line of the text: the reader's lines count from 1. */
  place(line: number): { file: string; line: number } {
    const own = line - 1 - this.#before - this.firstLine;
    if (own >= 0 && own + this.firstLine < this.#lines.length) return { file: MAIN, line: own + 1 };
    if (own >= 0) return { file: "tests", line: own + this.firstLine - this.#lines.length + 1 };
    return { file: "hidden lines", line };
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
export function producedOf({ document, context, firstLine, files }: ProduceContext): Source {
  const texts = (...roles: string[]) =>
    context
      .filter((c) => roles.includes(c.role))
      .map((c) => c.text)
      .join("\n");
  return new Source(document.text, {
    firstLine,
    before: texts("prelude", "setup"),
    after: texts("tests"),
    files: files.map(({ name, text }) => ({ name, text })),
  });
}
