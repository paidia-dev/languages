/**
 * What a program writes to its standard error, with its places. Zig's library cannot look up a place
 * in the page: where it would print a trace it says so, and here the trace takes that line's place.
 */
import type { Item, Range } from "@paidia/protocol";
import { shownPath, stderr } from "./messages.ts";
import type { Place, Places } from "./places.ts";
import { MAIN, type Source } from "./source.ts";

/** What the library says; after it, the numbers of an error's places (compiler/traces.patch). */
const SAYS = "Cannot print stack trace: debug info unavailable for target";
// biome-ignore lint/suspicious/noControlCharactersInRegex: the escape of a colour
const COLOUR = /\x1b\[[\d;]*m/g;
// biome-ignore lint/suspicious/noControlCharactersInRegex: the same, not all of it yet
const BEGUN = /\x1b(?:\[[\d;]*)?$/;
/** How a panic starts. */
const PANIC = /^(?:thread \d+ )?panic: /;
/** So many different calls are shown. */
const MOST = 16;

/** The calls in Zig's own form, and the reader's line that is the last of them. */
export function trace(calls: Place[], source: Source): { text: string; range?: Range } {
  let range: Range | undefined;
  const shown = calls.map(({ name, at }) => {
    if (!at) return `in ${name}\n`;
    const { file, line, column } = at;
    if (file !== MAIN) return `${shownPath(file)}:${line}:${column}: in ${name}\n`;
    const place = source.place(line);
    const own = source.position(line, column);
    if (!own) return `${place.file}:${place.line}:${column}: in ${name}\n`;
    const code = source.line(own.line);
    const indent = code.length - code.trimStart().length;
    if (own.line >= source.firstLine)
      range ??= {
        start: { line: own.line, character: indent },
        end: { line: own.line, character: code.trimEnd().length },
      };
    const mark = " ".repeat(Math.max(own.character - indent, 0));
    return `${place.file}:${place.line}:${column}: in ${name}\n    ${code.trim()}\n    ${mark}^\n`;
  });
  // A recursion without end has as many calls as the browser tells, most of them the same.
  const runs: { text: string; times: number }[] = [];
  for (const text of shown) {
    const last = runs.at(-1);
    if (last?.text === text) last.times++;
    else runs.push({ text, times: 1 });
  }
  const lines = runs
    .slice(0, MOST)
    .map(({ text, times }) =>
      times === 1 ? text : `${text}    the same call ${times - 1} more times\n`,
    );
  const more = runs.slice(MOST).reduce((sum, { times }) => sum + times, 0);
  if (more > 0) lines.push(`and ${more} more calls\n`);
  return { text: lines.join(""), ...(range ? { range } : {}) };
}

/** What a program writes, in pieces: `print` gets each as it comes, with the traces in it. */
export class Stderr {
  readonly #print: (text: string) => void;
  readonly #places: () => Places;
  readonly #source: Source;
  /** A line that may become the library's words. */
  #line = "";
  /** The last trace, until something follows it. */
  #trace: { text: string; range?: Range } | undefined;
  /** The empty line after it. */
  #apart = "";
  /** The line that is being printed, without colours. */
  #begun = "";
  #panicked = false;
  #failed = false;

  constructor(print: (text: string) => void, places: () => Places, source: Source) {
    this.#print = print;
    this.#places = places;
    this.#source = source;
  }

  /** `stack` gives the browser's stack while the program writes. */
  write(text: string, stack: () => string): void {
    const lines = (this.#line + text).split("\n");
    this.#line = lines.pop() ?? "";
    for (const line of lines) {
      const plain = line.replace(COLOUR, "");
      if (plain.startsWith(SAYS)) {
        const numbers = plain.slice(SAYS.length).match(/\d+/g);
        const calls = numbers
          ? numbers.flatMap((n) => this.#places().numbered(Number(n)) ?? [])
          : this.#places().calls(stack());
        this.#flush();
        this.#trace = this.trace(calls);
        this.#failed ||= numbers !== null;
      } else if (plain === "" && this.#trace) {
        // The library ends a trace with an empty line.
        this.#apart = "\n";
      } else {
        this.#flush();
        this.#show(`${line}\n`);
      }
    }
    // What may become the library's words waits, and so does a colour alone.
    const begun = this.#line.replace(COLOUR, "").replace(BEGUN, "");
    if (SAYS.startsWith(begun.slice(0, SAYS.length))) return;
    this.#flush();
    this.#show(this.#line);
    this.#line = "";
  }

  #show(text: string): void {
    const plain = text.replace(COLOUR, "");
    this.#begun += plain;
    // The library writes it apart, and the program may have left a line without its end.
    if (PANIC.test(plain) || PANIC.test(this.#begun)) this.#panicked = true;
    this.#begun = this.#begun.slice(this.#begun.lastIndexOf("\n") + 1);
    this.#print(text);
  }

  #flush(): void {
    if (this.#trace) this.#print(this.#trace.text + this.#apart);
    this.#trace = undefined;
    this.#apart = "";
  }

  /** The calls as they are shown. */
  trace(calls: Place[]): ReturnType<typeof trace> {
    return trace(calls, this.#source);
  }

  /** The program has ended: its last trace, with the reader's line. */
  end(): Item[] {
    const last = this.#trace;
    this.#trace = undefined;
    if (this.#line.replace(COLOUR, "") !== "") this.#print(this.#line);
    this.#line = "";
    return last && last.text !== "" ? [stderr(last.text, last.range)] : [];
  }

  /** Whether the program has said itself why it ended: a panic, or an error that `main` returned. */
  get saysWhy(): boolean {
    return this.#panicked || this.#failed;
  }
}
