/**
 * What a script writes, as items. The page shows each item in a block of its own, so what a
 * script writes to one stream in a row is one item, sent again (`op: "replace"`) as it grows:
 * `printf a; printf b` reads `ab`, and a colour set by one write holds for the next.
 *
 * Text longer than `LONGEST` is not sent again: its whole lines go as an item without an id,
 * which the worker library cuts to fit messages, and the line after them starts the next item.
 * A colour does not hold across that cut.
 */
import type { Item } from "@paidia/protocol";

export type Stream = "stdout" | "stderr";

/** The longest text that is sent again, in UTF-16 units. */
export const LONGEST = 16 * 1024;

export const written = (stream: Stream, text: string): Item => ({
  kind: "text/x-ansi",
  data: { stream, text },
});

export interface Writer {
  write(stream: Stream, text: string): void;
  /** Sends what is not sent yet. */
  flush(): void;
}

/**
 * A writer that sends at most every `every` milliseconds, but the first write at once: a script
 * that then never ends (the timeout) still shows it. A timer sends the rest while one sleeps.
 */
export function writer(emit: (items: Item[]) => void, every = 40): Writer {
  let open: { id: string; stream: Stream; text: string; sent: number } | undefined;
  let count = 0;
  let flushed = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (open === undefined || open.text.length === open.sent) return;
    flushed = performance.now();
    const { id, stream, text, sent } = open;
    const again = (part: string): Item => ({ ...written(stream, part), id, op: "replace" });
    if (text.length <= LONGEST) {
      open.sent = text.length;
      emit([again(text)]);
      return;
    }
    const items: Item[] = [];
    // The line whose start is shown already ends in its own item, unless it is endless.
    const end = sent === 0 ? 0 : text.indexOf("\n", sent - 1) + 1;
    const from = end < sent || end > 2 * LONGEST ? sent : end;
    if (from > sent) items.push(again(text.slice(0, from)));
    // Then the whole lines, and the last one if it is as long itself.
    const lines = Math.max(text.lastIndexOf("\n") + 1, from);
    const to = text.length - lines > LONGEST ? text.length : lines;
    if (to > from) items.push(written(stream, text.slice(from, to)));
    const rest = text.slice(to);
    count += 1;
    open = { id: `written-${count}`, stream, text: rest, sent: rest.length };
    if (rest !== "") items.push({ ...written(stream, rest), id: open.id, op: "replace" });
    emit(items);
  };

  return {
    write(stream, text) {
      if (open !== undefined && open.stream !== stream) {
        flush();
        open = undefined;
      }
      if (open === undefined) {
        count += 1;
        open = { id: `written-${count}`, stream, text: "", sent: 0 };
      }
      open.text += text;
      if (performance.now() - flushed > every) flush();
      else timer ??= setTimeout(flush, every);
    },
    flush,
  };
}
