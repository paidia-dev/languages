/**
 * How much of a document's messages an adapter sends the host, and how often. A language server
 * gives the output of each command as diagnostics, without a limit, and a page may be on the other
 * side of a remote, which ends a session at a message over 4 MiB. coq-lsp also gives the whole
 * document's list again after each sentence: `Search nat.` with MathComp loaded and sixty
 * sentences after it are 260 MB.
 */
import type { Range } from "@paidia/protocol";

/** The most characters of a document's diagnostics, and of what a run of it printed. */
export const MOST_DIAGNOSTICS = 128 * 1024;
export const MOST_RUN = 512 * 1024;

/** What of a language server's diagnostic counts here. */
export interface Message {
  range: Range;
  /** LSP's: 1 error, 2 warning, 3 information, 4 hint. */
  severity?: number;
  message: string;
}

/** What a message counts for besides its text: its place, as JSON. */
const PLACE = 150;

/** The least a command is given; past `most / LEAST` commands, the last ones are left out. */
const LEAST = 500;

const size = (d: Message) => d.message.length + PLACE;
const sum = (sizes: readonly number[]) => sizes.reduce((a, b) => a + b, 0);
const isError = (d: Message) => (d.severity ?? 1) === 1;

const place = (a: Range, b: Range) =>
  a.start.line - b.start.line || a.start.character - b.start.character;

/** Says what is not shown, where `d` is, as output of a command (3). */
const note = <D extends Message>(d: D, message: string): D => ({ ...d, severity: 3, message });

const count = (n: number, one: string, many: string) => `${n} more ${n === 1 ? one : many}`;

/**
 * A document's messages in about `most` characters. If they are longer, the commands that print
 * most are cut, all to one length, and each says how much of it is left out; a command that
 * prints little keeps it all. Errors come before the rest of what is kept.
 */
export function within<D extends Message>(list: readonly D[], most: number): D[] {
  if (sum(list.map(size)) <= most) return [...list];
  // The messages of one sentence have one range; an error has its own.
  const commands = new Map<string, D[]>();
  for (const d of [...list].sort((a, b) => place(a.range, b.range))) {
    const key = JSON.stringify(d.range);
    const command = commands.get(key);
    if (command) command.push(d);
    else commands.set(key, [d]);
  }
  let kept = [...commands.values()];
  const room = Math.max(1, Math.floor(most / LEAST));
  const end: D[] = [];
  if (kept.length > room) {
    const last = kept.at(-1)?.[0] as D;
    const left = kept.length - room;
    kept.sort((a, b) => Number(b.some(isError)) - Number(a.some(isError)));
    kept = kept.slice(0, room);
    end.push(note(last, `[${count(left, "command's", "commands'")} messages are not shown]`));
  }
  const share = fairShare(
    kept.map((command) => sum(command.map(size))),
    most,
  );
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

/** The first messages of a command within `most` characters, its errors before all others. */
function cut<D extends Message>(command: readonly D[], most: number): D[] {
  if (sum(command.map(size)) <= most) return [...command];
  const ordered = [...command].sort((a, b) => Number(isError(b)) - Number(isError(a)));
  const kept: D[] = [];
  let left = most;
  for (const d of ordered) {
    if (size(d) > left) break;
    kept.push(d);
    left -= size(d);
  }
  const first = ordered[0] as D;
  // One message that is too long by itself.
  if (kept.length === 0) kept.push({ ...first, message: clip(first.message, most - PLACE) });
  const more = ordered.length - kept.length;
  if (more === 0) return kept;
  return [
    ...kept,
    note(first, `[${count(more, "message", "messages")} of this command not shown]`),
  ];
}

/** A text within `most` characters: cut at the end of a line, with how much is left out. */
export function clip(text: string, most: number): string {
  if (text.length <= most) return text;
  const start = text.slice(0, Math.max(0, most));
  const shown = start.slice(0, start.lastIndexOf("\n") + 1 || undefined);
  return `${shown}[${count(text.length - shown.length, "character", "characters")} not shown]`;
}

export interface Newest<T> {
  /** Hands `value` on, now or once the time is over; a newer one takes its place until then. */
  push(value: T): void;
  /** Hands on now what waits. */
  flush(): void;
  /** Forgets what waits. */
  stop(): void;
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
