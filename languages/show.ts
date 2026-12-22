/** Items for outputs that are read rather than printed: tables, notes and code. */
import type { Item } from "@paidia/protocol";

export type Cell = string | number | boolean | null;

/** Rows of one table; a package says how many more there are. */
export const MAX_ROWS = 1000;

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

/** Text of a run on standard error, by itself. */
export const printed = (text: string): Item => ({
  kind: "text/x-ansi",
  data: { stream: "stderr", text },
});

/** `1,234,567`. */
export const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ",");
/** `1 row`, `2,000 rows`. */
export const count = (n: number, noun: string) => `${grouped(n)} ${noun}${n === 1 ? "" : "s"}`;

/** A number's cell, or the text as it is: a longer number would lose digits. */
export const cell = (text: string): string | number =>
  /^-?\d{1,15}$/.test(text) || /^-?\d{1,9}\.\d{1,6}$/.test(text) ? Number(text) : text;

/** Items that go on arriving, as one text cut to `length`. */
export const shortened = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length)}…` : text;
