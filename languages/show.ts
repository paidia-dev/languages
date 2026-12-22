/** Items for outputs that are read rather than printed: tables, notes and code. */
import type { Item } from "@paidia/protocol";

export type Cell = string | number | boolean | null;

/** Rows of one table; a package says how many more there are. */
export const MAX_ROWS = 1000;
/** Characters of a table, and of one cell: the page would draw more for long. */
const MAX_CHARACTERS = 1 << 21;
export const MAX_CELL = 2000;

/** The rows of a table that grows: the first ones, as many as fit, and the last one that counts. */
export class Rows<T> {
  readonly #first: T[] = [];
  #last: T | undefined;
  #characters = 0;
  #full = false;

  /** `size`: the characters the row is made from. `last`: whether it counts as the last one. */
  add(row: T, size: number, last = true): void {
    if (last) this.#last = row;
    this.#characters += size;
    this.#full ||=
      this.#first.length >= MAX_ROWS ||
      (this.#first.length > 0 && this.#characters > MAX_CHARACTERS);
    if (!this.#full) this.#first.push(row);
  }

  /** The first rows; with `last`, the last one that counts is among them. */
  shown(last: boolean): T[] {
    const row = this.#last;
    if (!last || row === undefined || this.#first.includes(row)) return this.#first;
    return [...this.#first.slice(0, MAX_ROWS - 1), row];
  }
}

/** Says which rows a table has, if not all: the first ones and, with `last`, the last one. */
export function rowsOf(shown: number, total: number, last: boolean): string[] {
  if (shown >= total) return [];
  const which = last ? `${grouped(shown - 1)} and the last` : grouped(shown);
  return [`The table has the first ${which} of ${grouped(total)}.`];
}

/** Characters kept of a stream that may go on without an end. */
export const MAX_KEPT = 1_000_000;

/** `text` with `more` after it, as far as it is kept. */
export const kept = (text: string, more: string) =>
  text.length < MAX_KEPT ? (text + more).slice(0, MAX_KEPT) : text;

/** With an `id`, an item takes the place of the one with that `id`. */
const named = (id: string | undefined) => (id ? { id, op: "replace" as const } : {});

export const note = (text: string, id?: string): Item => ({
  kind: "text/plain",
  data: `${text}\n`,
  ...named(id),
});

export const table = (columns: string[], rows: Cell[][], id?: string): Item => ({
  kind: "application/vnd.playground.table+json",
  data: { columns, rows },
  ...named(id),
});

export const code = (language: string, text: string): Item => ({
  kind: "application/vnd.playground.code+json",
  data: { language, text },
});

/** Text of a run on standard error. */
export const printed = (text: string): Item => ({
  kind: "text/x-ansi",
  data: { stream: "stderr", text },
});

/** What a package says of how a run ended. The `id` keeps it apart from what the program wrote. */
export const ending = (text: string): Item => ({ ...printed(text), id: "end" });

/** `1,234,567`. */
export const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ",");
/** `1 row`, `2,000 rows`. */
export const count = (n: number, noun: string) => `${grouped(n)} ${noun}${n === 1 ? "" : "s"}`;

/** A number's cell, or the text as it is: a longer number would lose digits. */
export const cell = (text: string): string | number =>
  /^-?\d{1,15}$/.test(text) || /^-?\d{1,9}\.\d{1,6}$/.test(text) ? Number(text) : text;

/** `text`, cut to `length` characters. */
export const shortened = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length)}…` : text;

/** What the first output of a run may take, as the host counts it: in JSON, 32 MB at most. */
const MAX_PRINTED = 28 << 20;

/** The room for printed text: a flood of it is cut, and the reader told. */
export class Room {
  #left = MAX_PRINTED;
  #printed = 0;
  #full = false;

  /** What to print of `text`: the last time with a sentence, then nothing. */
  take(text: string): { text: string; full?: string } {
    if (this.#full) return { text: "" };
    // A line end is two characters there.
    const size = JSON.stringify(text).length - 2;
    this.#full = size > this.#left;
    const fits = this.#full ? text.slice(0, this.#left / 2) : text;
    this.#left -= size;
    this.#printed += fits.length;
    if (!this.#full) return { text };
    return {
      text: fits,
      full: `\n${grouped(this.#printed)} characters are printed; the rest is not.\n`,
    };
  }
}
