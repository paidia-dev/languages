/**
 * One run that several outputs of a document show parts of. The host asks for the outputs one after
 * the other: the first to ask starts the run, the others read what it made and what is to come, and
 * an output placed alone has its part without the others. An output that asks a second time, or a
 * document that changed, ends the run and starts another. Runs of several documents share nothing.
 *
 * A Stop ends the output in progress. The run ends with it and says what it found until then, for
 * the outputs that ask next: they do not start it again.
 */
import type { Item } from "@paidia/protocol";

export type Status = "ok" | "error";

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

/** `items` with later ones added, or put in the place of those they replace. */
function added(items: Item[], more: Item[]): Item[] {
  const all = [...items];
  for (const item of more) {
    const at = item.op === "replace" ? all.findIndex((i) => i.id === item.id) : -1;
    if (at < 0) all.push(item);
    else all[at] = item;
  }
  return all;
}

class SharedRun<P extends string> {
  readonly key: string;
  /** The parts read so far. */
  readonly taken = new Set<P>();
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
        this.#items.set(part, added(this.#items.get(part) ?? [], items));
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

  /** Ends the run by the reader's Stop, or because another takes its place. */
  stop(replaced: boolean): void {
    if (this.#ended) return;
    this.#replaced = replaced;
    this.#stop();
    this.#sink.end("error");
  }

  async read(part: P, reader: Reader, signal: AbortSignal): Promise<Status> {
    this.taken.add(part);
    if (this.#step !== "" && !this.#ended) reader.step(this.#step);
    const items = this.#items.get(part);
    if (items) reader.emit(items);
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
export class Runs<P extends string> {
  readonly #parts: number;
  readonly #runs = new Map<string, SharedRun<P>>();

  /** `parts`: how many outputs share a run. */
  constructor(parts: number) {
    this.#parts = parts;
  }

  /** Shows `part` of the run of document `uri` that `key` names, which `start` begins. */
  async read(
    uri: string,
    key: string,
    part: P,
    start: Start<P>,
    reader: Reader,
    signal: AbortSignal,
  ): Promise<Status> {
    let run = this.#runs.get(uri);
    if (!run || run.key !== key || run.taken.has(part)) {
      run?.stop(true);
      run = new SharedRun(key, start);
      this.#runs.set(uri, run);
    }
    const status = await run.read(part, reader, signal);
    if (run.taken.size === this.#parts && this.#runs.get(uri) === run) this.#runs.delete(uri);
    return status;
  }
}
