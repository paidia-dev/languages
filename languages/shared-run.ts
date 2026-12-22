/**
 * One run that several outputs of a document show parts of. The host asks for the outputs one after
 * the other: the first to ask starts the run, the others read what it made and what is to come, and
 * an output placed alone has its part without the others. An output that asks a second time, or a
 * document that changed, ends the run and starts another. Runs of several documents share nothing.
 *
 * A Stop ends the output in progress. The run ends with it and says what it found until then, for
 * the outputs that the host asks for next: they do not start it again. Nothing in a request tells
 * these from a later press. But a press asks for the first output first, so a request for it starts
 * a run; and the others are asked for at once, so after `STOPPED_MS` a stopped run is forgotten.
 */
import type { Item } from "@paidia/protocol";

export type Status = "ok" | "error";

/** How long a stopped run is kept, from the Stop or the last part that was read. */
const STOPPED_MS = 1000;
/** As many runs are kept; past them, those that ended go, the oldest first. */
const MAX_KEPT = 16;

/** Who shows a part: gets its items and the name of what is being done. */
export interface Reader {
  emit(items: Item[]): void;
  step(name: string): void;
}

/** What a run is given to work with. */
export interface Sink<P extends string> {
  /** Shows items; one with `op: "replace"` takes the place of the one with its `id`. */
  emit(part: P, items: Item[]): void;
  /** Names what is being done. The host counts its limit from the last step it heard of. */
  step(name: string): void;
  /** Ends the run; what is emitted later is dropped. */
  end(status: Status): void;
}

/**
 * Starts a run. The function it gives back ends the work at once, by the reader's Stop: what it
 * emits before it returns is the last of the run.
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
  /** When it was stopped, or when a part was last read after that. */
  #stopped: number | undefined;
  readonly #items = new Map<P, Item[]>();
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
        for (const [reader, own] of this.#readers) if (own === part) reader.emit(items);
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
  has(part: P, first: P | undefined): boolean {
    if (this.#taken.has(part)) return false;
    if (this.#stopped === undefined) return true;
    return part !== first && performance.now() - this.#stopped < STOPPED_MS;
  }

  /** Ends the run by the reader's Stop, or because another takes its place. */
  stop(replaced: boolean): void {
    if (this.#ended) return;
    this.#replaced = replaced;
    this.#stopped = performance.now();
    this.#stop();
    this.#sink.end("error");
  }

  async show(part: P, reader: Reader, signal: AbortSignal): Promise<Status> {
    this.#taken.add(part);
    if (this.#stopped !== undefined) this.#stopped = performance.now();
    if (this.#step !== "" && !this.#ended) reader.step(this.#step);
    const items = this.#items.get(part);
    if (items) reader.emit([...items]);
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

  /** `parts`: the outputs that share a run, in the manifest's order. `begin`: the run of an input. */
  constructor(parts: readonly P[], begin: (input: I) => Start<P>) {
    this.#parts = parts;
    this.#begin = begin;
  }

  /** Shows `part` of the run of document `uri` on `input`: another input is another run. */
  async read(uri: string, input: I, part: P, reader: Reader, signal: AbortSignal): Promise<Status> {
    const key = JSON.stringify(input);
    let run = this.#runs.get(uri);
    if (!run || run.key !== key || !run.has(part, this.#parts[0])) {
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
