/**
 * How much of a document's messages an adapter sends the host, and how often. A language server
 * gives the output of each command as diagnostics, without a limit, and a page may be on the other
 * side of a remote, which ends a session at a message over 4 MiB, or after five seconds of more
 * than 1 MiB each. Lean and coq-lsp also give the whole document's list again after each command:
 * `Search nat.` with MathComp loaded and sixty sentences after it are 260 MB.
 */
import type { Range } from "@paidia/protocol";

/** The most of a document's diagnostics, and of what a run of it printed, in bytes of JSON. */
export const MOST_DIAGNOSTICS = 128 * 1024;
export const MOST_RUN = 512 * 1024;

/** How often the host hears a document's diagnostics while it is checked (ms). */
export const DIAGNOSTICS_EVERY = 400;
/** How often a page hears what is still checked: it takes thirty of these messages in a second. */
export const CHECKING = { burst: 10, every: 60 };

/** The `code` of the diagnostic in place of a list that was too long to read (child.ts). */
export const TOO_LONG = "too-long";

/** What of a language server's diagnostic counts here. */
export interface Message {
  range: Range;
  /** LSP's: 1 error, 2 warning, 3 information, 4 hint. */
  severity?: number;
  message: string;
}

/** What a command is given at the least, if it has as much, in bytes. */
const LEAST = 500;

const encoder = new TextEncoder();
/**
 * What `value` takes as JSON, in bytes, as a remote counts it: a box-drawing character is 3 of
 * them, a control character 6.
 */
const bytes = (value: unknown) => encoder.encode(JSON.stringify(value)).length;
/** The same of a text within a message: without its quotes. */
const textBytes = (text: string) => bytes(text) - 2;

const sizes = new WeakMap<Message, number>();
/** What `d` takes in a list, counted once. */
function size(d: Message): number {
  const known = sizes.get(d) ?? bytes(d) + 1;
  sizes.set(d, known);
  return known;
}
const sum = (sizes: readonly number[]) => sizes.reduce((a, b) => a + b, 0);
/** What `list` counts for against a limit. */
export const sizeOf = (list: readonly Message[]) => sum(list.map(size));
const isError = (d: Message) => (d.severity ?? 1) === 1;

const place = (a: Range, b: Range) =>
  a.start.line - b.start.line || a.start.character - b.start.character;

/** Says what is not shown, where `d` is, as output of a command (3). */
const note = <D extends Message>(d: D, message: string): D => ({ ...d, severity: 3, message });

const count = (n: number, one: string, many: string) => `${n} more ${n === 1 ? one : many}`;

/**
 * A document's messages in about `most` bytes. If they are longer, the commands that print
 * most are cut, all to one length, and each says how much of it is left out; a command that
 * prints little keeps it all. Of more commands than fit, those with an error are kept, then the
 * first ones. Errors come before the rest of what is kept.
 */
export function within<D extends Message>(list: readonly D[], most: number): D[] {
  if (sizeOf(list) <= most) return [...list];
  // The messages of one sentence have one range; an error has its own.
  const commands = new Map<string, D[]>();
  for (const d of [...list].sort((a, b) => place(a.range, b.range))) {
    const key = JSON.stringify(d.range);
    const command = commands.get(key);
    if (command) command.push(d);
    else commands.set(key, [d]);
  }
  const all = [...commands.values()];
  const last = all.at(-1)?.[0] as D;
  const kept: D[][] = [];
  let left = most;
  for (const command of all.sort((a, b) => Number(b.some(isError)) - Number(a.some(isError)))) {
    left -= Math.min(sizeOf(command), LEAST);
    if (left < 0) break;
    kept.push(command);
  }
  const more = all.length - kept.length;
  const end =
    more === 0
      ? []
      : [note(last, `[${count(more, "command's", "commands'")} messages are not shown]`)];
  const share = fairShare(kept.map(sizeOf), most);
  return [...kept.flatMap((command) => cut(command, share)), ...end];
}

/** The size that every part of `sizes` may have, so that all of them are within `most`. */
function fairShare(sizes: readonly number[], most: number): number {
  let left = most;
  let parts = sizes.length;
  for (const one of [...sizes].sort((a, b) => a - b)) {
    if (one * parts > left) return left / parts;
    left -= one;
    parts--;
  }
  return Number.POSITIVE_INFINITY;
}

/**
 * The first messages of a command within `most` bytes, its errors before all others. The one
 * that does not fit is cut, if there is room for some of it.
 */
function cut<D extends Message>(command: readonly D[], most: number): D[] {
  if (sizeOf(command) <= most) return [...command];
  const ordered = [...command].sort((a, b) => Number(isError(b)) - Number(isError(a)));
  const kept: D[] = [];
  let left = most;
  for (const d of ordered) {
    if (size(d) > left) {
      if (kept.length === 0 || left >= LEAST)
        kept.push({ ...d, message: clip(d.message, left - (size(d) - textBytes(d.message))) });
      break;
    }
    kept.push(d);
    left -= size(d);
  }
  const more = ordered.length - kept.length;
  if (more === 0) return kept;
  const first = ordered[0] as D;
  return [
    ...kept,
    note(first, `[${count(more, "message", "messages")} of this command not shown]`),
  ];
}

/** A text within `most` bytes of JSON: cut at the end of a line, with how much is left out. */
export function clip(text: string, most: number): string {
  if (textBytes(text) <= most) return text;
  const start = text.slice(0, fitting(text, most));
  const shown = start.slice(0, start.lastIndexOf("\n") + 1 || undefined);
  return `${shown}[${count(text.length - shown.length, "character", "characters")} not shown]`;
}

/**
 * How many characters of `text` fit into `most` bytes of JSON: each is a byte or more. None is cut in
 * two, since a half of one takes 6 bytes and the whole 4.
 */
function fitting(text: string, most: number): number {
  let fit = 0;
  let over = Math.max(0, Math.min(Math.floor(most), text.length)) + 1;
  while (over - fit > 1) {
    const middle = (fit + over) >> 1;
    if (textBytes(text.slice(0, middle)) <= most) fit = middle;
    else over = middle;
  }
  return fit;
}

/**
 * Hands on what a program prints as it comes, until it is `most` bytes of JSON. `end` says how much
 * more there was.
 */
export function bounded(most: number, hand: (stream: "stdout" | "stderr", text: string) => void) {
  let left = most;
  let more = 0;
  return {
    print(stream: "stdout" | "stderr", text: string): void {
      const fit = more > 0 ? 0 : textBytes(text) <= left ? text.length : fitting(text, left);
      more += text.length - fit;
      if (fit === 0) return;
      left -= textBytes(text.slice(0, fit));
      hand(stream, text.slice(0, fit));
    },
    end(): void {
      if (more > 0) hand("stdout", `\n[${count(more, "character", "characters")} not shown]\n`);
    },
  };
}

export interface Newest<T> {
  /** Hands `value` on, now or once the time is over; a newer one takes its place until then. */
  push(value: T): void;
  /** Hands on now what waits. */
  flush(): void;
  /** Forgets what waits. */
  stop(): void;
}

/**
 * Hands on the newest value of each key, so many a second over all of them: at most `burst` at once, and
 * then one in `every` milliseconds, the key that waited longest first. One that is `urgent` waits for
 * nothing, and the others wait longer for it.
 */
export function newestOfEach<K, T>(
  { burst, every }: { burst: number; every: number },
  hand: (key: K, value: T) => void,
) {
  const waiting = new Map<K, T>();
  let left = burst;
  let since = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const next = () => {
    timer = undefined;
    const now = Date.now();
    const more = Math.floor((now - since) / every);
    left = Math.min(burst, left + more);
    since = left === burst ? now : since + more * every;
    for (const [key, value] of waiting) {
      if (left <= 0) {
        timer = setTimeout(next, since + every - now);
        return;
      }
      left--;
      waiting.delete(key);
      hand(key, value);
    }
  };
  return {
    push(key: K, value: T, urgent = false): void {
      if (urgent) {
        waiting.delete(key);
        left--;
        hand(key, value);
        return;
      }
      waiting.set(key, value);
      if (timer === undefined) next();
    },
    forget: (key: K): void => void waiting.delete(key),
  };
}

/** Hands on the newest of the values it is given, one in `every` milliseconds. */
export function newest<T>(every: number, hand: (value: T) => void): Newest<T> {
  let waiting: { value: T } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = Number.NEGATIVE_INFINITY;
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
    waiting = undefined;
  };
  const flush = () => {
    const next = waiting;
    stop();
    if (!next) return;
    last = Date.now();
    hand(next.value);
  };
  return {
    push(value) {
      waiting = { value };
      const wait = last + every - Date.now();
      if (wait <= 0) flush();
      else timer ??= setTimeout(flush, wait);
    },
    flush,
    stop,
  };
}
