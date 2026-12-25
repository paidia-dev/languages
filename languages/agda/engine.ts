/**
 * Agda, built for WebAssembly (WASI) by GHC's WebAssembly backend
 * (modules/languages/_agda/wasm.nix), run once per request in an in-memory
 * file system. Used by the two workers (./check.ts, ./lsp.ts) and by the
 * build that precompiles the standard library (./stdlib.ts).
 *
 * Why once per request. Agda's interactive mode reads commands from stdin and
 * blocks on it, which needs a thread that waits on a shared buffer, so
 * SharedArrayBuffer, which a sandboxed frame cannot have (the framework's docs/plan.md D7).
 * Here every command is known when Agda asks for it: the load, then questions
 * that may follow from the answers before them. After the last one stdin ends,
 * the program exits, and the instance is dropped. An instance starts in a
 * fraction of a second, so no state needs to stay.
 *
 * Agda reads stdin in a thread of its own, ahead of its work. So stdin (`Stdin`)
 * says "nothing yet" while a command is worked on. Agda has answered it when
 * nothing is left for it to do but wait for stdin: then it polls that without a
 * time limit (`poll`). A computing Agda polls every few milliseconds, which is
 * where a question that takes too long is given up.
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

/** A directory tree from a map of paths ("a/b.agda") to contents, under `prefix`. */
function tree(files: Files, prefix: string): Map<string, File | Directory> {
  const root = new Map<string, File | Directory>();
  for (const [path, content] of files) {
    const parts = `${prefix}/${path}`.split("/").filter(Boolean);
    let dir = root;
    for (const part of parts.slice(0, -1)) {
      let next = dir.get(part);
      if (!(next instanceof Directory)) {
        next = new Directory(new Map());
        dir.set(part, next);
      }
      dir = next.contents as Map<string, File | Directory>;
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

export interface Run {
  /** The document's path, as Agda names it. */
  file: string;
  module: string;
  /** One response per command that Agda answered. */
  responses: Response[];
  /** The program's error stream, and a crash, if there was one. */
  log: string[];
  crash?: string;
  /** The file system as the run left it (the build reads the interfaces Agda wrote). */
  root: Map<string, File | Directory>;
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

/** Thrown out of Agda to end a run whose questions took too long. */
const ENOUGH = Symbol("enough");

/**
 * Load `text` and answer the other `commands` after it. `std` holds the standard library, or is
 * empty. `limit` gives how long the questions after the load may take, from how long it took
 * (milliseconds); what is not answered by then stays unanswered.
 */
export function runAgda(
  module: WebAssembly.Module,
  std: Files,
  text: string,
  commands: Commands,
  limit: (load: number) => number = () => Infinity,
): Run {
  const doc = documentPath(text);
  const project = encoder.encode("name: playground\ninclude: .\n");
  const home = tree(
    new Map([
      ["playground.agda-lib", project],
      [doc.path.slice(HOME.length + 1), encoder.encode(text)],
    ]),
    HOME,
  );
  const root = new Map<string, File | Directory>([...home, ...tree(std, STD)]);
  root.set("share", new Directory(new Map()));

  let stdout: string[] = [];
  const log: string[] = [];
  const stdin = new Stdin();
  const wasi = new WASI(
    [
      "agda",
      "--interaction-json",
      ...(std.size > 0 ? [`-i${STD}/src`] : []),
      "+RTS",
      "-V1",
      "-RTS",
    ],
    ["Agda_datadir=/share", `HOME=${HOME}`, `PWD=${HOME}`],
    [
      stdin,
      ConsoleStdout.lineBuffered((line) => stdout.push(line)),
      ConsoleStdout.lineBuffered((line) => log.push(line)),
      new PreopenDirectory("/", root),
    ],
    { debug: false },
  );
  const run: Run = { file: doc.path, module: doc.module, responses: [], log, root };

  const queue = commands(doc.path)[Symbol.iterator]();
  const give = ({ done, value }: IteratorResult<string, unknown>) => {
    stdin.input = encoder.encode(done ? "" : `${value}\n`);
  };
  const started = performance.now();
  let until = Infinity;
  /** Agda waits for the next command: what it printed is its answer to the last. */
  const answered = () => {
    const answer = parseResponse(stdout, doc.path);
    stdout = [];
    if (run.responses.push(answer) === 1) {
      const now = performance.now();
      until = now + limit(now - started);
      if (!answer.loaded) return give({ done: true, value: undefined });
    }
    give(queue.next(answer));
  };
  const poll = (subscriptions: number, events: number, count: number, written: number): number => {
    if (performance.now() > until) throw ENOUGH;
    const view = new DataView((instance.exports["memory"] as WebAssembly.Memory).buffer);
    // Of stdin alone, or of a clock beside it.
    const at = Array.from({ length: count }, (_, i) => subscriptions + i * SUBSCRIPTION.size);
    const clock = at.find((s) => view.getUint8(s + SUBSCRIPTION.type) === CLOCK);
    if (clock === undefined && stdin.input === undefined) answered();
    const event = (stdin.input === undefined ? clock : undefined) ?? at[0] ?? subscriptions;
    view.setBigUint64(events, view.getBigUint64(event, true), true);
    view.setUint16(events + EVENT.error, 0, true);
    view.setUint8(events + EVENT.type, view.getUint8(event + SUBSCRIPTION.type));
    view.setBigUint64(events + EVENT.bytes, BigInt(stdin.input?.length ?? 0), true);
    view.setUint16(events + EVENT.flags, 0, true);
    view.setUint32(written, 1, true);
    return 0;
  };
  const instance = new WebAssembly.Instance(module, {
    wasi_snapshot_preview1: {
      ...wasi.wasiImport,
      poll_oneoff: poll,
    } as WebAssembly.ModuleImports,
  });
  give(queue.next());
  try {
    wasi.start(instance);
  } catch (error) {
    // proc_exit throws; anything else but the limit is a trap of the program.
    if (error !== ENOUGH && !(error instanceof WASIProcExit)) run.crash = String(error);
  }
  return run;
}
