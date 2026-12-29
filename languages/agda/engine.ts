/**
 * Agda, built for WebAssembly (WASI) by GHC's WebAssembly backend
 * (modules/languages/_agda/wasm.nix), in an in-memory file system. Used by
 * the two workers (./load.ts) and by the build that precompiles the standard
 * library (./stdlib.ts).
 *
 * Agda's interactive mode reads commands from stdin and blocks on it. A worker
 * could wait there only on a shared buffer, which a sandboxed frame cannot
 * have (the framework's docs/plan.md D7). Two ways around it:
 *
 * - `runAgda`: an Agda for one text. Every command is known when Agda asks for
 *   it: the load, then questions that may follow from the answers before them.
 *   After the last one stdin ends, and the program exits.
 * - ./staying.ts, where the browser can suspend WebAssembly: Agda waits for the
 *   next text, with the library it has read.
 *
 * Agda reads stdin in a thread of its own, ahead of its work. So stdin (`Stdin`)
 * says "nothing yet" while a command is worked on. Agda has answered it when
 * nothing is left for it to do but wait for stdin: then it polls that without a
 * time limit (`poll`). A computing Agda polls every few milliseconds, which is
 * where a question that takes too long is given up.
 *
 * `-F1.2`: the runtime collects garbage once its old data has grown by a fifth,
 * not twofold, so an Agda that stays keeps half the memory (docs/plan.md L27).
 *
 * The file system:
 *
 *   /home/playground/playground.agda-lib   the project: its root, so that
 *                                          Agda's search for a project file
 *                                          ends here instead of walking up
 *                                          past the root, which WASI refuses
 *   /home/playground/<Module/Path>.agda    the document
 *   /std/...                               the standard library: sources and
 *                                          their interfaces (stdlib.bin)
 *   /share                                 Agda's data directory: Agda writes
 *                                          its built-in modules here on start
 */
import {
  ConsoleStdout,
  Directory,
  File,
  OpenFile,
  PreopenDirectory,
  WASI,
  WASIProcExit,
} from "@bjorn3/browser_wasi_shim";
import { documentPath, HOME, STD } from "./commands.ts";
import { parseResponse, type Response } from "./messages.ts";

/** Files by path, without a leading slash. */
export type Files = Map<string, Uint8Array>;

const encoder = new TextEncoder();

/** The project a document is in. */
const PROJECT = encoder.encode("name: playground\ninclude: .\n");

type Tree = Map<string, File | Directory>;

/** A directory tree from a map of paths ("a/b.agda") to contents, under `prefix`. */
function tree(files: Files, prefix: string): Tree {
  const root: Tree = new Map();
  for (const [path, content] of files) {
    const parts = `${prefix}/${path}`.split("/").filter(Boolean);
    let dir = root;
    for (const part of parts.slice(0, -1)) {
      let next = dir.get(part);
      if (!(next instanceof Directory)) {
        next = new Directory(new Map());
        dir.set(part, next);
      }
      dir = next.contents as Tree;
    }
    const name = parts.at(-1);
    if (name !== undefined) dir.set(name, new File(content));
  }
  return root;
}

/** Every file under a directory, by its path relative to it. */
export function filesUnder(dir: Directory, prefix = "", out: Files = new Map()): Files {
  for (const [name, entry] of dir.contents) {
    const path = prefix ? `${prefix}/${name}` : name;
    if (entry instanceof Directory) filesUnder(entry, path, out);
    else if (entry instanceof File) out.set(path, entry.data);
  }
  return out;
}

/** The text of a file, by its absolute path; undefined if there is none. */
export function textOf(root: Tree, path: string): string | undefined {
  let found: File | Directory | undefined = new Directory(root);
  for (const part of path.split("/").filter(Boolean))
    found = found instanceof Directory ? (found.contents as Tree).get(part) : undefined;
  return found instanceof File ? new TextDecoder().decode(found.data) : undefined;
}

export interface Run {
  /** The document's path, as Agda names it. */
  file: string;
  module: string;
  /** One response per command that Agda answered. */
  responses: Response[];
  /** The program's error stream, and a crash, if there was one. */
  log: string[];
  crash?: string;
  /** The files that Agda has, the library's and its own among them (`textOf`). */
  root: Tree;
}

/**
 * The commands of a run, given the document's path: the load, then the questions after it, if it
 * loads (Agda would load a text that does not anew for each). A generator is given each answer.
 */
export type Commands = (file: string) => Iterable<string, unknown, Response>;

/** WASI's error for a read that would block. */
const EAGAIN = 6;

/** Agda's stdin: a command each time Agda has nothing else to do, and the end after the last. */
class Stdin extends OpenFile {
  /** What the next read gives; undefined while Agda works. Nothing is the end. */
  input: Uint8Array | undefined;

  constructor() {
    super(new File([]));
  }

  override fd_read(size: number) {
    if (this.input === undefined) return { ret: EAGAIN, data: new Uint8Array() };
    const data = this.input.slice(0, size);
    this.input = this.input.subarray(size);
    if (data.length > 0 && this.input.length === 0) this.input = undefined;
    return { ret: 0, data };
  }
}

/** The sizes of WASI's subscription, and where the parts of it and of an event are. */
const SUBSCRIPTION = { size: 48, type: 8 };
const EVENT = { error: 8, type: 10, bytes: 16, flags: 24 };
const CLOCK = 0;

/** Thrown out of Agda to end it. */
export const ENOUGH = Symbol("enough");

/** What ended Agda, if it was a trap of the program: its exit (`proc_exit`) throws too. */
export const crashOf = (error: unknown): string | undefined =>
  error === ENOUGH || error instanceof WASIProcExit ? undefined : String(error);

/** A text, the commands about it, and Agda's answers. */
export class Talk {
  readonly run: Run;
  readonly #commands: Iterator<string, unknown, Response>;

  constructor(text: string, commands: Commands) {
    const { path, module } = documentPath(text);
    this.run = { file: path, module, responses: [], log: [], root: new Map() };
    this.#commands = commands(path)[Symbol.iterator]();
  }

  first(): string | undefined {
    return this.#given(this.#commands.next());
  }

  /** The command after the one that Agda answered with these lines, or undefined after the last. */
  next(lines: readonly string[]): string | undefined {
    const answer = parseResponse(lines, this.run.file);
    const loads = this.run.responses.push(answer) === 1;
    const next = this.#given(this.#commands.next(answer));
    // Agda would load a text that does not load anew for each question.
    return loads && !answer.loaded ? undefined : next;
  }

  #given({ done, value }: IteratorResult<string, unknown>): string | undefined {
    return done ? undefined : String(value);
  }
}

/** An Agda that has not started: `polls` is called whenever it polls its stdin. */
export class Process {
  readonly instance: WebAssembly.Instance;
  readonly #root: Tree;
  readonly #wasi: WASI;
  readonly #home = new Directory(new Map());
  readonly #stdin = new Stdin();
  #lines: string[] = [];
  #log: string[] = [];

  /**
   * `polls` learns whether Agda waits, having done all it was told, or computes. It may give a command
   * (`give`), or throw to end Agda; where `suspending` wraps the import, it may also give a promise,
   * for which Agda then waits.
   */
  constructor(
    module: WebAssembly.Module,
    std: Files,
    polls: (waits: boolean) => Promise<void> | undefined,
    suspending: (poll: (...args: number[]) => unknown) => unknown = (poll) => poll,
  ) {
    this.#root = tree(std, STD);
    this.#root.set("share", new Directory(new Map()));
    const [, parent = "", name = ""] = HOME.split("/");
    this.#root.set(parent, new Directory(new Map([[name, this.#home]])));
    this.#wasi = new WASI(
      [
        "agda",
        "--interaction-json",
        ...(std.size > 0 ? [`-i${STD}/src`] : []),
        "+RTS",
        "-V1",
        "-F1.2",
        "-RTS",
      ],
      ["Agda_datadir=/share", `HOME=${HOME}`, `PWD=${HOME}`],
      [
        this.#stdin,
        ConsoleStdout.lineBuffered((line) => this.#lines.push(line)),
        ConsoleStdout.lineBuffered((line) => this.#log.push(line)),
        new PreopenDirectory("/", this.#root),
      ],
      { debug: false },
    );
    const stdin = this.#stdin;
    const poll = (subscriptions: number, events: number, count: number, written: number) => {
      const memory = () => new DataView(this.memory.buffer);
      // Of stdin alone, or of a clock beside it.
      const at = Array.from({ length: count }, (_, i) => subscriptions + i * SUBSCRIPTION.size);
      const clock = at.find((s) => memory().getUint8(s + SUBSCRIPTION.type) === CLOCK);
      const answer = () => {
        const view = memory();
        const event = (stdin.input === undefined ? clock : undefined) ?? at[0] ?? subscriptions;
        view.setBigUint64(events, view.getBigUint64(event, true), true);
        view.setUint16(events + EVENT.error, 0, true);
        view.setUint8(events + EVENT.type, view.getUint8(event + SUBSCRIPTION.type));
        view.setBigUint64(events + EVENT.bytes, BigInt(stdin.input?.length ?? 0), true);
        view.setUint16(events + EVENT.flags, 0, true);
        view.setUint32(written, 1, true);
        return 0;
      };
      const wait = polls(clock === undefined && stdin.input === undefined);
      return wait ? wait.then(answer) : answer();
    };
    this.instance = new WebAssembly.Instance(module, {
      wasi_snapshot_preview1: {
        ...this.#wasi.wasiImport,
        poll_oneoff: suspending(poll as (...args: number[]) => unknown),
      } as WebAssembly.ModuleImports,
    });
  }

  get memory(): WebAssembly.Memory {
    return this.instance.exports["memory"] as WebAssembly.Memory;
  }

  /** Whether Agda has read all that it was given. */
  get heard(): boolean {
    return this.#stdin.input === undefined;
  }

  /** Runs Agda until it ends. */
  start(): void {
    this.#wasi.start(this.instance);
  }

  /** The same for an Agda that suspends: what starts it, given its entry. */
  begin<T>(start: (entry: unknown) => T): T {
    (this.#wasi as unknown as { inst: WebAssembly.Instance }).inst = this.instance;
    return start(this.instance.exports["_start"]);
  }

  /** A command, or the end of them. */
  give(command: string | undefined): void {
    this.#stdin.input = encoder.encode(command === undefined ? "" : `${command}\n`);
  }

  /** What Agda printed since it was last asked. */
  take(): string[] {
    const lines = this.#lines;
    this.#lines = [];
    return lines;
  }

  /** The text of a talk is all that the project holds, and what Agda says goes to it. */
  text(talk: Talk, text: string): void {
    const { file, log } = talk.run;
    const home = tree(
      new Map([
        ["playground.agda-lib", PROJECT],
        [file.slice(HOME.length + 1), encoder.encode(text)],
      ]),
      "",
    );
    this.#home.contents.clear();
    for (const [path, entry] of home) this.#home.contents.set(path, entry);
    this.#lines = [];
    this.#log = log;
    talk.run.root = this.#root;
  }
}

/**
 * Load `text` in an Agda of its own and answer the other `commands` after it. `std` holds the standard
 * library, or is empty. `limit` gives how long the questions after the load may take, from how long
 * it took (milliseconds); what is not answered by then stays unanswered.
 */
export function runAgda(
  module: WebAssembly.Module,
  std: Files,
  text: string,
  commands: Commands,
  limit: (load: number) => number = () => Infinity,
): Run {
  const talk = new Talk(text, commands);
  const started = performance.now();
  let until = Infinity;
  const agda = new Process(module, std, (waits) => {
    const now = performance.now();
    if (now > until) throw ENOUGH;
    if (!waits) return undefined;
    if (talk.run.responses.length === 0) until = now + limit(now - started);
    agda.give(talk.next(agda.take()));
    return undefined;
  });
  agda.text(talk, text);
  agda.give(talk.first());
  try {
    agda.start();
  } catch (error) {
    const crash = crashOf(error);
    if (crash !== undefined) talk.run.crash = crash;
  }
  return talk.run;
}
