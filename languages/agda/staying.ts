/**
 * An Agda that stays between the texts of a worker (./load.ts), so that the library is read once. It
 * needs a browser that can suspend WebAssembly (JSPI, `WebAssembly.Suspending`); in another, each text
 * has an Agda of its own (`runAgda`).
 *
 * Agda waits for its next command in one WASI call, a poll of its stdin without a time limit. That
 * poll gives a promise here, for which the browser suspends Agda. A computing Agda polls too: from
 * there it lets the worker hear its messages, and is told to give a check up (`Cmd_abort`). It then
 * forgets what it read for that check. So the editor's Agda reads what a text imports from the library
 * first, by a load of its own that is never given up (`Stay.read`). A run's does not: the second load
 * takes half a second, and the reader waits for it.
 *
 * The answer is that of a fresh Agda. A load sets Agda back to its first state but for the interfaces
 * it has read, and the project holds the text of that load alone. What Agda still remembers is where
 * each module's file is: a text that imports what an earlier text was called, or is itself called as a
 * module of the library, gets a new Agda.
 */
import { command, commands, documentPath } from "./commands.ts";
import { imports, isBuiltIn, withoutComments } from "./names.ts";
import { type Commands, crashOf, ENOUGH, type Files, Process, type Run, Talk } from "./engine.ts";

interface Jspi {
  Suspending: new (f: (...args: number[]) => unknown) => unknown;
  promising: (f: unknown) => () => Promise<unknown>;
}

/** Whether this browser can suspend WebAssembly, so that an Agda can stay. */
export const canStay = (): boolean =>
  typeof (WebAssembly as unknown as Partial<Jspi>).Suspending === "function";

/** How long a computing Agda keeps the worker from its messages, in ms. */
const SLICE_MS = 100;

/**
 * The memory that an Agda may have after a check, in bytes; one with more makes way for a new one, since
 * a WebAssembly memory never shrinks. With all of the default modules Agda has 200 MB and stays there
 * (docs/plan.md L27): what goes past this is one text that computed much.
 */
const MOST_BYTES = 400e6;

interface Asked {
  talk: Talk;
  started: number;
  signal: AbortSignal | undefined;
  /** It only reads modules of the library, which ends, and is not given up. */
  reads: boolean;
  /** Agda was told to give up, and its answer does not count. */
  over: boolean;
  done: () => void;
}

/** Where the source of a module of the library is in it. */
const sourceOf = (module: string) => `src/${module.replaceAll(".", "/")}.agda`;

/** One Agda that waits for its next text. */
class Stay {
  /** How many files of the library it was given. */
  readonly library: number;
  readonly #std: Files;
  /** What the texts were called. */
  readonly names = new Set<string>();
  /** The modules of the library that it has read for them. */
  readonly #read = new Set<string>();
  readonly #process: Process;
  readonly #othersWait: () => boolean;
  readonly #patience: number;
  ended = false;
  #over = false;
  #asked: Asked | undefined;
  #handed = 0;
  #waits: { go: () => void; end: (why: unknown) => void } | undefined;

  constructor(module: WebAssembly.Module, std: Files, othersWait: () => boolean, patience: number) {
    const jspi = WebAssembly as unknown as Jspi;
    this.library = std.size;
    this.#std = std;
    this.#othersWait = othersWait;
    this.#patience = patience;
    this.#process = new Process(
      module,
      std,
      (waits) => {
        if (this.#over) throw ENOUGH;
        return waits ? this.#idle() : this.#computes();
      },
      (poll) => new jspi.Suspending(poll),
    );
    this.#process
      .begin((entry) => jspi.promising(entry)())
      .catch((error: unknown) => {
        const crash = crashOf(error);
        if (crash !== undefined && this.#asked) this.#asked.talk.run.crash = crash;
      })
      .then(() => {
        this.ended = true;
        this.#asked?.done();
      });
  }

  get bytes(): number {
    return this.#process.memory.buffer.byteLength;
  }

  /** Agda has done what it was told: it gets the talk's next command, or waits for the next talk. */
  #idle(): Promise<void> | undefined {
    const asked = this.#asked;
    if (asked) {
      const next = asked.over ? undefined : asked.talk.next(this.#process.take());
      if (next !== undefined) {
        this.#process.give(next);
        return undefined;
      }
      this.#asked = undefined;
      asked.done();
    }
    return new Promise((go, end) => {
      this.#waits = { go, end };
    });
  }

  #computes(): Promise<void> | undefined {
    const asked = this.#asked;
    if (asked && !asked.over && this.#process.heard && this.#enough(asked)) {
      asked.over = true;
      this.#process.give(command(asked.talk.run.file, "Cmd_abort"));
    }
    if (performance.now() - this.#handed < SLICE_MS) return undefined;
    return new Promise((go) => {
      setTimeout(() => {
        this.#handed = performance.now();
        go();
      });
    });
  }

  /** Whether Agda is to give up, since nobody waits for its answer, or another does and has for long. */
  #enough({ talk, started, signal, reads }: Asked): boolean {
    if (reads) return false;
    if (signal?.aborted) return true;
    if (performance.now() - started <= this.#patience || !this.#othersWait()) return false;
    talk.run.crash = `the check took longer than ${this.#patience / 1000} s, and another text waited`;
    return true;
  }

  /** Reads the modules of the library that a text imports, so that they stay if the text is given up. */
  async read(text: string): Promise<void> {
    const modules = [...new Set(imports(withoutComments(text)))].filter(
      (name) => this.#std.has(sourceOf(name)) && !this.#read.has(name),
    );
    if (modules.length === 0 || this.ended) return;
    // Under the text's own name, so that Agda learns of no other.
    const header = `module ${documentPath(text).module} where\n`;
    const lines = modules.map((name) => `import ${name}\n`);
    await this.#ask(`${header}${lines.join("")}`, (file) => [commands.load(file)], undefined, true);
    for (const name of modules) this.#read.add(name);
  }

  ask(text: string, commands: Commands, signal?: AbortSignal): Promise<Run> {
    return this.#ask(text, commands, signal, false);
  }

  async #ask(
    text: string,
    commands: Commands,
    signal: AbortSignal | undefined,
    reads: boolean,
  ): Promise<Run> {
    const talk = new Talk(text, commands);
    this.names.add(talk.run.module);
    await new Promise<void>((done) => {
      const started = performance.now();
      this.#asked = { talk, started, signal, reads, over: false, done };
      this.#handed = started;
      this.#process.text(talk, text);
      this.#process.give(talk.first());
      this.#waits?.go();
      this.#waits = undefined;
    });
    return talk.run;
  }

  /** Ends an Agda that has no text: at once if it waits, else when it next polls. */
  end(): void {
    this.#over = true;
    this.#waits?.end(ENOUGH);
  }
}

/** The Agda of a worker: one after the other, and one text at a time. */
export class StayingAgda {
  readonly #module: WebAssembly.Module;
  readonly #std: Files;
  readonly #patience: number;
  readonly #readsFirst: boolean;
  #stay: Stay | undefined;
  #turn: Promise<unknown> = Promise.resolve();
  #waiting = 0;

  /**
   * `std` may be filled later (./load.ts). `patience` is how long a check may take that another waits
   * behind, in ms. With `readsFirst` the library's modules are read before the text that imports them, and
   * that time does not count.
   */
  constructor(module: WebAssembly.Module, std: Files, patience: number, readsFirst: boolean) {
    this.#module = module;
    this.#std = std;
    this.#patience = patience;
    this.#readsFirst = readsFirst;
  }

  /**
   * `runAgda` in the Agda that stays. Once `signal` is aborted nobody waits for the answer: Agda gives
   * the text up, and the promise rejects with the signal's reason.
   */
  check(text: string, commands: Commands, signal?: AbortSignal): Promise<Run> {
    return this.#next(async () => {
      signal?.throwIfAborted();
      let stay = this.#for(text);
      if (this.#readsFirst) {
        await stay.read(text);
        signal?.throwIfAborted();
        if (stay.ended) stay = this.#start();
      }
      const run = await stay.ask(text, commands, signal);
      if (stay.bytes > MOST_BYTES) this.#renew(text);
      signal?.throwIfAborted();
      return run;
    });
  }

  #next<T>(work: () => Promise<T>): Promise<T> {
    this.#waiting++;
    const result = this.#turn.then(() => {
      this.#waiting--;
      return work();
    });
    this.#turn = result.catch(() => {});
    return result;
  }

  /** The Agda that answers for this text as a fresh one would. */
  #for(text: string): Stay {
    const stay = this.#stay;
    const { module } = documentPath(text);
    if (
      stay &&
      !stay.ended &&
      stay.library === this.#std.size &&
      !this.#std.has(sourceOf(module)) &&
      !isBuiltIn(module) &&
      // Also what only looks like a comment to `withoutComments`.
      ![...imports(text), ...imports(withoutComments(text))].some((name) => stay.names.has(name))
    )
      return stay;
    return this.#start();
  }

  #start(): Stay {
    this.#stay?.end();
    this.#stay = new Stay(this.#module, this.#std, () => this.#waiting > 0, this.#patience);
    return this.#stay;
  }

  /** A new Agda. If no text waits for it, it reads what this one imports while the reader reads the answer. */
  #renew(text: string): void {
    const stay = this.#start();
    if (this.#waiting === 0) void this.#next(() => stay.read(text));
  }
}
