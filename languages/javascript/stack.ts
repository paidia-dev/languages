/**
 * Where an error of a program came from, for the reader: the calls that its stack names, in the form of
 * Chromium, Firefox or Safari, as places in the text they wrote.
 */
import type { Position } from "@paidia/protocol";
import type { Diagnostic, TextDocument } from "@paidia/worker";
import { inFile } from "../beside.ts";
import { importing } from "./files.ts";
import { inspect } from "./inspect.ts";
import type { Language } from "./language.ts";
import { positionIn } from "./positions.ts";

export interface Call {
  /** The URL of the module it is in. */
  url: string;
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
 * The calls in the modules `urls` that an error came through, the innermost first; places count from 0.
 * The constructors of its own class are left out: the call before them made the error, and Firefox
 * names one also where the class has none.
 */
export function callsIn(error: unknown, ...urls: readonly string[]): Call[] {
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
    const url = urls.find((one) => line.includes(`${one}:`));
    if (url === undefined) return [];
    const start = line.indexOf(`${url}:`);
    const [, row, column] = /^(\d+):(\d+)/.exec(line.slice(start + url.length + 1)) ?? [];
    const head = line.slice(0, start);
    const name = V8.exec(head) ?? AT.exec(head);
    if (row === undefined || name === null) return [];
    return [
      {
        url,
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

/** A file beside the program that ran: its name, and what leads to its text from the JavaScript. */
export interface RanFile {
  name: string;
  map: string | undefined;
}

/** A program's text as its reader knows it: `map` leads to it from the JavaScript that ran. */
export class Source {
  readonly #lines: string[];
  readonly #first: number;
  readonly #last: number;
  readonly #language: Pick<Language, "id" | "extension">;
  readonly #map: string | undefined;
  readonly #document: TextDocument;
  readonly #files: ReadonlyMap<string, RanFile>;

  constructor(
    document: TextDocument,
    language: Pick<Language, "id" | "extension">,
    map: string | undefined,
    /** The files beside it, by the URLs that they ran under. */
    files: ReadonlyMap<string, RanFile> = new Map(),
  ) {
    this.#document = document;
    this.#files = files;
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

  /** The calls in the program `url` and in the files beside it that an error came through. */
  calls(error: unknown, url: string): Call[] {
    return callsIn(error, url, ...this.#files.keys());
  }

  /** The place in a file beside the program of a call in one: `greet.js:2:5`. */
  #inFile({ url, at }: Call): string | undefined {
    const file = this.#files.get(url);
    const place = file && positionIn(file.map, at);
    return place && `${file.name}:${place.line + 1}:${place.character + 1}`;
  }

  /** The place in the document of one in the JavaScript. */
  from(at: Position): Position | undefined {
    return positionIn(this.#map, at);
  }

  /** An error with the calls it came through, those of the program `url` and its files, as Node.js prints one. */
  report(error: unknown, url: string): string {
    return inspect(error, (one) =>
      this.calls(one, url)
        .slice(0, MOST)
        .flatMap((call) => {
          const own = this.#files.has(call.url) ? undefined : this.from(call.at);
          const place = own ? this.told(own) : this.#inFile(call);
          if (place === undefined) return [];
          return `at ${call.name === "" ? place : `${call.name} (${place})`}`;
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

  /**
   * Marks the innermost of `calls` that is in the reader's lines, or else where they name the file that
   * the error came from. A message about a file begins with its name and line.
   */
  markCall(calls: readonly Call[], message: string): Diagnostic | undefined {
    const [first] = calls;
    const inside = first && this.#inFile(first)?.replace(/:\d+$/, "");
    const said = inside === undefined ? message : `${inside}: ${message}`;
    for (const { url, at } of calls) {
      const place = this.#files.has(url) ? undefined : this.from(at);
      const mark = place && this.mark(place, said);
      if (mark) return mark;
    }
    const file = first && this.#files.get(first.url);
    if (file === undefined || inside === undefined) return undefined;
    const line = Number(inside.slice(file.name.length + 1));
    const { id } = this.#language;
    return inFile(this.#document, file.name, importing(file.name), [{ line, message }], id);
  }
}
