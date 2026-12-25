/**
 * One run that several outputs of a document show parts of. The host asks for the outputs one after
 * the other: the first to ask starts the run, the others read what it made and what is to come, and
 * an output placed alone has its part without the others. An output that asks a second time, or a
 * document that changed, ends the run and starts another. Runs of several documents share nothing.
 *
 * A Stop ends the run, and nothing of it is kept: the host asks for no other output after a Stop,
 * so whichever is asked for next is of a new press, and starts a run.
 */
import type { Item } from "@paidia/protocol";

export type Status = "ok" | "error";

/** As many runs are kept; past them, those that ended go, the oldest first. */
const MAX_KEPT = 16;

type Stream = "stdout" | "stderr";

/** Who shows a part: the context of a request (`ProduceContext`), as far as a run uses it. */
export interface Reader {
  emit(items: Item[]): void;
  print(stream: Stream, text: string): void;
  step(name: string): void;
}

/** What a run is given to work with. */
export interface Sink<P extends string> {
  /** Shows items; one with `op: "replace"` takes the place of the one with its `id`. */
  emit(part: P, items: Item[]): void;
  /** Shows what the program prints, at each write. */
  print(part: P, stream: Stream, text: string): void;
  /** Names what is being done. The host counts its limit from the last step it heard of. */
  step(name: string): void;
  /** Ends the run; what is emitted later is dropped. */
  end(status: Status): void;
}

/**
 * Starts a run. The function it gives back ends the work at once, by a Stop or for another run of the
 * document: what it emits before it returns is the last of the run, for who still reads it.
 */
export type Start<P extends string> = (sink: Sink<P>) => () => void;

/** Adds later items to `items`, or puts them in the place of those they replace. */
function add(items: Item[], more: Item[]): Item[] {
  for (const item of more) {
    const at = item.op === "replace" ? items.findIndex((i) => i.id === item.id) : -1;
    if (at < 0) items.push(item);
    else items[at] = item;
  }
  return items;
}

class SharedRun<P extends string> {
  readonly key: string;
  /** The parts read so far. */
  readonly #taken = new Set<P>();
  #stopped = false;
  readonly #items = new Map<P, Item[]>();
  /** Of a part whose last item is what the program printed: that text, which the next write goes on. */
  readonly #printed = new Map<P, { stream: Stream; text: string }>();
  readonly #readers = new Map<Reader, P>();
  readonly #status: Promise<Status>;
  #end: (status: Status) => void = () => {};
  #ended = false;
  #replaced = false;
  #step = "";
  readonly #stop: () => void;
  readonly #sink: Sink<P>;

  constructor(key: string, start: Start<P>) {
    this.key = key;
    this.#status = new Promise((resolve) => {
      this.#end = resolve;
    });
    this.#sink = {
      emit: (part, items) => {
        if (this.#ended || items.length === 0) return;
        this.#items.set(part, add(this.#items.get(part) ?? [], items));
        this.#printed.delete(part);
        for (const [reader, own] of this.#readers) if (own === part) reader.emit(items);
      },
      print: (part, stream, text) => {
        if (this.#ended || text === "") return;
        const last = this.#printed.get(part);
        if (last?.stream === stream) last.text += text;
        else {
          const data = { stream, text };
          this.#items.set(part, add(this.#items.get(part) ?? [], [{ kind: "text/x-ansi", data }]));
          this.#printed.set(part, data);
        }
        for (const [reader, own] of this.#readers) if (own === part) reader.print(stream, text);
      },
      step: (name) => {
        if (this.#ended) return;
        this.#step = name;
        for (const reader of this.#readers.keys()) reader.step(name);
      },
      end: (status) => {
        this.#ended = true;
        this.#end(status);
      },
    };
    this.#stop = start(this.#sink);
  }

  get ended(): boolean {
    return this.#ended;
  }

  /** Whether every one of `parts` was read. */
  read(parts: readonly P[]): boolean {
    return this.#taken.size === parts.length;
  }

  /** Whether a request for `part` may be of the press that started this run. */
  has(part: P): boolean {
    return !this.#stopped && !this.#taken.has(part);
  }

  /** Ends the run by the reader's Stop, or because another takes its place. */
  stop(replaced: boolean): void {
    if (this.#ended) return;
    this.#replaced = replaced;
    this.#stopped = true;
    this.#stop();
    this.#sink.end("error");
  }

  async show(part: P, reader: Reader, signal: AbortSignal): Promise<Status> {
    this.#taken.add(part);
    if (this.#step !== "" && !this.#ended) reader.step(this.#step);
    const items = this.#items.get(part);
    if (items) reader.emit([...items]);
    // The reader has that text: a later write is another item.
    this.#printed.delete(part);
    this.#readers.set(reader, part);
    let cancelled = false;
    const aborted = new Promise<Status>((resolve) => {
      const abort = () => {
        cancelled = true;
        this.#readers.delete(reader);
        if (this.#readers.size === 0) this.stop(false);
        resolve("error");
      };
      if (signal.aborted) abort();
      else signal.addEventListener("abort", abort);
    });
    const status = await Promise.race([this.#status, aborted]);
    this.#readers.delete(reader);
    if (this.#replaced && !cancelled)
      reader.emit([{ kind: "text/plain", data: "Stopped: the document runs again.\n" }]);
    return status;
  }
}

/** The last run of each document, until every part of it was read. */
export class Runs<P extends string, I> {
  readonly #parts: readonly P[];
  readonly #begin: (input: I) => Start<P>;
  readonly #runs = new Map<string, SharedRun<P>>();

  /** `parts`: the outputs that share a run. `begin`: the run of an input. */
  constructor(parts: readonly P[], begin: (input: I) => Start<P>) {
    this.#parts = parts;
    this.#begin = begin;
  }

  /** Shows `part` of the run of document `uri` on `input`: another input is another run. */
  async read(uri: string, input: I, part: P, reader: Reader, signal: AbortSignal): Promise<Status> {
    const key = JSON.stringify(input);
    let run = this.#runs.get(uri);
    if (!run || run.key !== key || !run.has(part)) {
      run?.stop(true);
      this.#runs.delete(uri);
      run = new SharedRun(key, this.#begin(input));
      this.#runs.set(uri, run);
      for (const [old, { ended }] of this.#runs)
        if (ended && this.#runs.size > MAX_KEPT) this.#runs.delete(old);
    }
    const status = await run.show(part, reader, signal);
    if (run.read(this.#parts) && this.#runs.get(uri) === run) this.#runs.delete(uri);
    return status;
  }
}
