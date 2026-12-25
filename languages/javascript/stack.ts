/**
 * Where an error of a program came from, for the reader: the calls that its stack names, in the form of
 * Chromium, Firefox or Safari, as places in the text they wrote.
 */
import type { Position } from "@paidia/protocol";
import type { Diagnostic, TextDocument } from "@paidia/worker";
import { inspect } from "./inspect.ts";
import type { Language } from "./language.ts";
import { positionIn } from "./positions.ts";

export interface Call {
  /** As the engine names the function; empty outside one. */
  name: string;
  at: Position;
}

/** Chromium's `    at async divide (URL:2:26)`, and `    at URL:7:1` outside a function. */
const V8 = /^\s*at (?:async )?(?:(.+) \()?$/;
/** Firefox's and Safari's `divide@URL:2:26`; Firefox puts `async*` before what waited. */
const AT = /^(?:.*\*)?([^*]*)@$/;
/** What the two call a place outside a named function. */
const NAMELESS = /^(?:(?:async )?(?:module|global|eval) code|anonymous)$|\/?<+$/;

/** The names of an error's class and of those it extends. */
function classesOf(error: unknown): Set<string> {
  const names = new Set<string>();
  for (let one = Object.getPrototypeOf(error); one; one = Object.getPrototypeOf(one))
    names.add(String(one.constructor?.name));
  return names;
}

/**
 * The calls in the module `url` that an error came through, the innermost first; places count from 0.
 * The constructors of its own class are left out: the call before them made the error, and Firefox
 * names one also where the class has none.
 */
export function callsIn(error: unknown, url: string): Call[] {
  let stack: unknown;
  let classes = new Set<string>();
  try {
    stack = (error as { stack?: unknown } | null | undefined)?.stack;
    if (typeof stack === "string") classes = classesOf(error);
  } catch {
    // The error is the program's own object.
  }
  if (typeof stack !== "string") return [];
  const calls = stack.split("\n").flatMap((line) => {
    const start = line.indexOf(`${url}:`);
    if (start < 0) return [];
    const [, row, column] = /^(\d+):(\d+)/.exec(line.slice(start + url.length + 1)) ?? [];
    const head = line.slice(0, start);
    const name = V8.exec(head) ?? AT.exec(head);
    if (row === undefined || name === null) return [];
    return [
      {
        name: (name[1] ?? "").replace(NAMELESS, ""),
        at: { line: Number(row) - 1, character: Number(column) - 1 },
      },
    ];
  });
  const first = calls.findIndex(({ name }) => !classes.has(name.replace(/^new /, "")));
  return first < 0 ? calls : calls.slice(first);
}

/** As many calls are told as Chromium and Node.js tell. */
const MOST = 10;

/** A program's text as its reader knows it: `map` leads to it from the JavaScript that ran. */
export class Source {
  readonly #lines: string[];
  readonly #first: number;
  readonly #last: number;
  readonly #language: Pick<Language, "id" | "extension">;
  readonly #map: string | undefined;

  constructor(
    document: TextDocument,
    language: Pick<Language, "id" | "extension">,
    map: string | undefined,
  ) {
    const { text, firstLine, codeEnd } = document;
    this.#lines = text.split("\n");
    this.#first = firstLine;
    this.#last = text.slice(0, codeEnd).split("\n").length - 1;
    this.#language = language;
    this.#map = map;
  }

  /** A place in the document as the reader counts: the hidden lines before and after theirs have a name of their own. */
  told({ line, character }: Position): string {
    const [file, from] =
      line < this.#first
        ? ["setup", 0]
        : line > this.#last
          ? ["after", this.#last + 1]
          : ["main", this.#first];
    return `${file}${this.#language.extension}:${line - from + 1}:${character + 1}`;
  }

  /** The place in the document of one in the JavaScript. */
  from(at: Position): Position | undefined {
    return positionIn(this.#map, at);
  }

  /** An error with the calls it came through, those of the module `url`, as Node.js prints one. */
  report(error: unknown, url: string): string {
    return inspect(error, (one) =>
      callsIn(one, url)
        .slice(0, MOST)
        .flatMap(({ name, at }) => {
          const place = this.from(at);
          if (place === undefined) return [];
          return `at ${name === "" ? this.told(place) : `${name} (${this.told(place)})`}`;
        }),
    );
  }

  /** Marks the reader's line from the place `start` on; nothing for a hidden one. */
  mark(start: Position, message: string): Diagnostic | undefined {
    const { line } = start;
    if (line < this.#first || line > this.#last) return undefined;
    const end = Math.max(start.character, (this.#lines[line] ?? "").trimEnd().length);
    return {
      range: { start, end: { line, character: end } },
      severity: 1,
      source: this.#language.id,
      message,
    };
  }

  /** Marks the innermost of `calls` that is in the reader's lines. */
  markCall(calls: readonly Call[], message: string): Diagnostic | undefined {
    for (const { at } of calls) {
      const place = this.from(at);
      const mark = place && this.mark(place, message);
      if (mark) return mark;
    }
    return undefined;
  }
}
