/**
 * The WASI host (preview 1) of the languages: for a compiler, an interpreter or the reader's program,
 * each a module that imports `wasi_snapshot_preview1`.
 *
 * The file system is a tree in memory, `Files`; a module sees it whole, at `/`, its working
 * directory, unless `preopens` says what it sees. There is no other: nothing reaches a disk or a
 * network. Standard input is the bytes the host has given and the module has not read; what the
 * module writes to standard output and error goes to a function.
 *
 * `proc_exit` records the status and returns. The C library's call of it is followed by an
 * `unreachable`, so the module traps there and the host reads `exitCode`. An exception of the
 * host's would not do: a `catch (...)` of a C++ program catches it, and no trap. Zig's library takes
 * a return for a fault of the program, and nothing there catches: `throwsAtExit`.
 */

/** The errors of WASI this host gives. */
const E = {
  ok: 0,
  badf: 8,
  exist: 20,
  inval: 28,
  isdir: 31,
  noent: 44,
  nospc: 51,
  notdir: 54,
  notempty: 55,
  notsup: 58,
  perm: 63,
  spipe: 70,
} as const;

/** What Chromium, Firefox and WebKit say when a module's calls nest too deeply for them. */
export const STACK_FULL = /call stack|recursion|stack overflow/i;

/** The same on Linux, where the number is another one. */
const LINUX: Record<number, number> = {
  [E.badf]: 9,
  [E.exist]: 17,
  [E.inval]: 22,
  [E.isdir]: 21,
  [E.noent]: 2,
  [E.nospc]: 28,
  [E.notdir]: 20,
  [E.notempty]: 39,
  [E.notsup]: 95,
  [E.perm]: 1,
  [E.spipe]: 29,
};

const TYPE = { device: 2, directory: 3, file: 4, stream: 6 } as const;
const ALL_RIGHTS = (1n << 30n) - 1n;
const SEEK_AND_TELL = (1n << 2n) | (1n << 5n);

/** When a file or directory was read and changed, in nanoseconds since 1970. */
interface Times {
  read: bigint;
  changed: bigint;
}
export interface File extends Times {
  type: "file";
  id: number;
  /** The content is the first `size` bytes; the rest is room to grow. */
  data: Uint8Array;
  size: number;
  /** How many names it has. */
  links: number;
  /** Takes each piece that a module writes, which the file then does not keep; valid during the call. */
  told?: (bytes: Uint8Array) => void;
}
export interface Directory extends Times {
  type: "directory";
  id: number;
  entries: Map<string, Node>;
}
export type Node = File | Directory;

const segments = (path: string) => path.split("/").filter((s) => s !== "" && s !== ".");

/**
 * A file tree in memory. `room` bounds what a module may add to it, in bytes. `now` is the time a
 * file is changed at, in nanoseconds since 1970: one and the same unless it is given, since clang
 * compares the times of what it compiled before.
 */
export class Files {
  readonly root: Directory;
  room: number;
  readonly now: () => bigint;
  #ids = 0;

  constructor(room = Number.POSITIVE_INFINITY, now = () => 0n) {
    this.room = room;
    this.now = now;
    this.root = this.directory();
  }

  #times(): Times {
    const now = this.now();
    return { read: now, changed: now };
  }
  directory(): Directory {
    return { type: "directory", id: ++this.#ids, entries: new Map(), ...this.#times() };
  }
  file(data: Uint8Array): File {
    return { type: "file", id: ++this.#ids, data, size: data.length, links: 1, ...this.#times() };
  }

  /**
   * The directory that holds, or would hold, `path`, and the name there (empty: `path` is that
   * directory itself); undefined if a directory on the way is missing.
   */
  place(path: string, from = this.root): { parent: Directory; name: string } | undefined {
    const way = [from];
    const names = segments(path);
    const name = names.at(-1) === ".." ? "" : (names.pop() ?? "");
    for (const step of names) {
      if (step === "..") {
        // Back along the way the path came, never above where it started.
        if (way.length > 1) way.pop();
        continue;
      }
      const next = way.at(-1)?.entries.get(step);
      if (next?.type !== "directory") return undefined;
      way.push(next);
    }
    return { parent: way.at(-1) as Directory, name };
  }

  /** The node at `path`; undefined if there is none. */
  find(path: string, from = this.root): Node | undefined {
    const place = this.place(path, from);
    return place && (place.name === "" ? place.parent : place.parent.entries.get(place.name));
  }

  /** Writes a file, with the directories on its way. */
  write(path: string, content: Uint8Array | string): void {
    const names = segments(path);
    const name = names.pop();
    if (name === undefined) throw new Error(`not the path of a file: ${path}`);
    let at = this.root;
    for (const step of names) {
      let next = at.entries.get(step);
      if (next?.type !== "directory") {
        next = this.directory();
        at.entries.set(step, next);
      }
      at = next;
    }
    const data = typeof content === "string" ? new TextEncoder().encode(content) : content;
    at.entries.set(name, this.file(data));
  }

  /** A file's content; undefined if there is no such file. */
  read(path: string): Uint8Array | undefined {
    const node = this.find(path);
    return node?.type === "file" ? node.data.subarray(0, node.size) : undefined;
  }

  /** Makes a file `size` bytes long, with zeros after its present end; false if there is no room. */
  resize(file: File, size: number): boolean {
    if (size > file.size) {
      if (size - file.size > this.room) return false;
      if (size > file.data.length) {
        const grown = new Uint8Array(Math.max(size, file.data.length * 2, 4096));
        grown.set(file.data.subarray(0, file.size));
        file.data = grown;
      } else file.data.fill(0, file.size, size);
    }
    this.room -= size - file.size;
    file.size = size;
    file.changed = this.now();
    return true;
  }
}

const nanoseconds = (milliseconds: number) => BigInt(Math.round(milliseconds * 1000)) * 1000n;
/**
 * A clock that gives the time of day, in nanoseconds since 1970. It goes on with the clock that
 * measures: `Date.now` counts whole milliseconds, and what waits until a time would wake too early.
 */
export function timeOfDay(): () => bigint {
  const start = nanoseconds(Date.now()) - nanoseconds(performance.now());
  return () => start + nanoseconds(performance.now());
}

export interface Options {
  files: Files;
  /** The program's name, then its arguments. */
  args: string[];
  /** The environment: the variables by their names. None unless given. */
  env?: Record<string, string>;
  /** The time of day, if the files have the same clock. */
  timeOfDay?: () => bigint;
  /** The directories the module sees, by its names for them and their paths in `files`. */
  preopens?: [name: string, path: string][];
  /** `proc_exit` ends the module by an exception, and does not return. */
  throwsAtExit?: boolean;
  /** The standard input: what is not read of it. */
  stdin?: { rest: Uint8Array };
  /**
   * Gives more input once `stdin` is read: a line, without its end, or bytes; null at the end. The module
   * waits for it (`canWait`): `runWaiting` starts such a one.
   */
  ask?: () => Promise<string | Uint8Array | null>;
  /** What the module writes to its standard output (1) and error (2); valid during the call. */
  write: (stream: 1 | 2, bytes: Uint8Array) => void;
  /**
   * The standard streams are pipes. Else they are a terminal to the C library, a device that
   * cannot seek: what a program prints is written line by line, so that no whole line is lost to
   * a trap.
   */
  piped?: boolean;
  /** Called before the module sleeps (`sleep(1)`): the time to show what it wrote. */
  beforeSleep?: () => void;
  /**
   * Waits so many milliseconds while the module sleeps, so that the worker does other things
   * meanwhile; without it the worker computes until then. The module waits for it, as for `ask`.
   */
  sleep?: (ms: number) => Promise<void>;
  /**
   * The module is one for wasm64, of Emscripten's C library: a pointer and a size have 8 bytes, and
   * the errors are Linux's.
   */
  wide?: boolean;
}

interface Descriptor {
  /** A file or directory, or a standard stream by its number. */
  target: Node | 0 | 1 | 2;
  position: number;
  append: boolean;
}

/** JSPI: a module that waits for a promise. */
const { Suspending, promising } = WebAssembly as unknown as {
  Suspending?: new (call: (...args: never[]) => number | Promise<number>) => () => number;
  promising(call: unknown): () => Promise<void>;
};
/** Whether a module can wait in this browser. */
export const canWait = Suspending !== undefined;

type Functions = Record<string, (...args: never[]) => number>;
type Waiting = Record<string, (...args: never[]) => number | Promise<number>>;

export class Wasi {
  /** The status the module gave to `proc_exit`; undefined if it did not call it. */
  exitCode: number | undefined;
  /** The import module `wasi_snapshot_preview1`. */
  readonly imports: Functions;
  readonly #options: Options;
  readonly #timeOfDay: () => bigint;
  readonly #descriptors = new Map<number, Descriptor>();
  /** The names of the open directories, from descriptor 3 on. */
  readonly #preopened: Uint8Array[] = [];
  #memory!: WebAssembly.Memory;
  #inputEnded = false;
  /** Ends `runWaiting` with an error. */
  #end: (error: unknown) => void = () => {};

  constructor(options: Options) {
    this.#options = options;
    this.#timeOfDay = options.timeOfDay ?? timeOfDay();
    const open = (target: Descriptor["target"]) =>
      this.#descriptors.set(this.#descriptors.size, { target, position: 0, append: false });
    for (const stream of [0, 1, 2] as const) open(stream);
    for (const [name, path] of options.preopens ?? [["/", "/"]]) {
      const directory = options.files.find(path);
      if (directory?.type !== "directory") throw new Error(`not a directory: ${path}`);
      open(directory);
      this.#preopened.push(new TextEncoder().encode(name));
    }
    // Pointers and sizes of wasm64 come as `bigint`. No number is larger than a `number` can be but the
    // time of a file, which no function of that library sets.
    const numbers = (args: (number | bigint)[]) => args.map(Number) as never[];
    const linux = (error: number) => LINUX[error] ?? error;
    this.imports = this.#functions();
    if (options.wide)
      for (const [name, call] of Object.entries(this.imports))
        this.imports[name] = (...args: (number | bigint)[]) => linux(call(...numbers(args)));
    if (!Suspending) return;
    for (const [name, call] of Object.entries(this.#waiting()))
      this.imports[name] = new Suspending(
        options.wide
          ? async (...args: (number | bigint)[]) => linux(await call(...numbers(args)))
          : call,
      );
  }

  /**
   * Runs an entry of the module's instance, `_start` unless `entry` names another. Gives the
   * exit status, or the trap or exception that ended the module.
   */
  run(instance: WebAssembly.Instance, entry = "_start"): { status: number } | { error: unknown } {
    this.attach(instance);
    try {
      (instance.exports[entry] as () => void)();
    } catch (error) {
      if (this.exitCode === undefined) return { error };
    }
    return { status: this.exitCode ?? 0 };
  }

  /**
   * The same for a module that waits (`ask`, `sleep`). Where what it waits for fails, as at a Stop, the run
   * ends with that error and the module never goes on: the destructors of a C++ program would run.
   */
  async runWaiting(
    instance: WebAssembly.Instance,
    entry = "_start",
  ): Promise<ReturnType<Wasi["run"]>> {
    this.attach(instance);
    const failed = new Promise<never>((_, reject) => {
      this.#end = reject;
    });
    try {
      await Promise.race([promising(instance.exports[entry])(), failed]);
    } catch (error) {
      if (this.exitCode === undefined) return { error };
    }
    return { status: this.exitCode ?? 0 };
  }

  /** The functions that wait for a promise, in the place of those that do not. */
  #waiting(): Waiting {
    const { ask, sleep, stdin, beforeSleep } = this.#options;
    /** What the module waits for, and gets only if it does not fail. */
    const waitFor = <T>(given: Promise<T>): Promise<T> =>
      given.catch((error) => {
        this.#end(error);
        return new Promise<never>(() => {});
      });
    const waiting: Waiting = {};
    if (ask && stdin)
      waiting["fd_read"] = (fd: number, list: number, count: number, out: number) => {
        const read = () => this.#read(fd, list, count, undefined, out);
        const asks =
          this.#descriptors.get(fd)?.target === 0 && stdin.rest.length === 0 && !this.#inputEnded;
        if (!asks) return read();
        return waitFor(ask()).then((more) => {
          if (more === null) this.#inputEnded = true;
          else stdin.rest = typeof more === "string" ? new TextEncoder().encode(`${more}\n`) : more;
          return read();
        });
      };
    if (sleep)
      waiting["poll_oneoff"] = (list: number, events: number, count: number, out: number) => {
        if (count === 0) return E.inval;
        const first = this.#soonest(list, count);
        const wait = Number(first.until - this.#now(1)) / 1e6;
        if (wait <= 0) return this.#wake(first, events, out);
        beforeSleep?.();
        return waitFor(sleep(wait)).then(() => this.#wake(first, events, out));
      };
    return waiting;
  }

  /** Gives the imports the instance's memory: `run` does, for whoever else calls an entry. */
  attach(instance: WebAssembly.Instance): void {
    this.#memory = instance.exports["memory"] as WebAssembly.Memory;
  }

  #view() {
    return new DataView(this.#memory.buffer);
  }
  #bytes(at: number, length: number) {
    return new Uint8Array(this.#memory.buffer, at >>> 0, length >>> 0);
  }
  #string(at: number, length: number) {
    return new TextDecoder().decode(this.#bytes(at, length));
  }

  /** The size or pointer at an address, the `i`th of its kind there. */
  #size(at: number, i: number): number {
    return this.#options.wide
      ? Number(this.#view().getBigUint64(at + i * 8, true))
      : this.#view().getUint32((at >>> 0) + i * 4, true);
  }
  #setSize(at: number, i: number, to: number): void {
    if (this.#options.wide) this.#view().setBigUint64(at + i * 8, BigInt(to), true);
    else this.#view().setUint32((at >>> 0) + i * 4, to, true);
  }

  /** The buffers of a scatter or gather list. */
  *#buffers(list: number, count: number): Generator<Uint8Array> {
    for (let i = 0; i < count; i++)
      yield this.#bytes(this.#size(list, i * 2), this.#size(list, i * 2 + 1));
  }

  #node(fd: number): Node | undefined {
    const target = this.#descriptors.get(fd)?.target;
    return typeof target === "object" ? target : undefined;
  }
  #file(fd: number): File | undefined {
    const node = this.#node(fd);
    return node?.type === "file" ? node : undefined;
  }
  /** What a `path_*` call names: from the directory `fd`, a path in the module's memory. */
  #path(fd: number, at: number, length: number) {
    const from = this.#node(fd);
    if (from?.type !== "directory") return undefined;
    const place = this.#options.files.place(this.#string(at, length), from);
    if (!place) return undefined;
    const { parent, name } = place;
    return { parent, name, node: name === "" ? parent : parent.entries.get(name) };
  }

  #read(fd: number, list: number, count: number, from: number | undefined, out: number): number {
    const descriptor = this.#descriptors.get(fd);
    let source: Uint8Array;
    let position: number;
    const { stdin } = this.#options;
    if (descriptor?.target === 0) {
      source = stdin?.rest ?? new Uint8Array();
      position = 0;
    } else {
      const file = this.#file(fd);
      if (!descriptor || !file) return this.#node(fd) ? E.isdir : E.badf;
      source = file.data.subarray(0, file.size);
      position = from ?? descriptor.position;
      file.read = this.#options.files.now();
    }
    let read = 0;
    for (const buffer of this.#buffers(list, count)) {
      const piece = source.subarray(position + read, position + read + buffer.length);
      buffer.set(piece);
      read += piece.length;
    }
    if (descriptor.target === 0) {
      if (stdin) stdin.rest = source.subarray(read);
    } else if (from === undefined) descriptor.position += read;
    this.#setSize(out, 0, read);
    return E.ok;
  }

  #write(fd: number, list: number, count: number, at: number | undefined, out: number): number {
    const descriptor = this.#descriptors.get(fd);
    let written = 0;
    if (descriptor?.target === 1 || descriptor?.target === 2) {
      for (const buffer of this.#buffers(list, count)) {
        if (buffer.length > 0) this.#options.write(descriptor.target, buffer);
        written += buffer.length;
      }
    } else {
      const file = this.#file(fd);
      if (!descriptor || !file) return E.badf;
      if (file.told) {
        for (const buffer of this.#buffers(list, count)) {
          file.told(buffer);
          written += buffer.length;
        }
        this.#setSize(out, 0, written);
        return E.ok;
      }
      let position = at ?? (descriptor.append ? file.size : descriptor.position);
      for (const buffer of this.#buffers(list, count)) {
        const end = position + buffer.length;
        if (end > file.size && !this.#options.files.resize(file, end)) return E.nospc;
        file.data.set(buffer, position);
        file.changed = this.#options.files.now();
        position = end;
        written += buffer.length;
      }
      if (at === undefined) descriptor.position = position;
    }
    this.#setSize(out, 0, written);
    return E.ok;
  }

  #type(target: Descriptor["target"]): number {
    if (typeof target === "object") return TYPE[target.type];
    return this.#options.piped ? TYPE.stream : TYPE.device;
  }

  #stat(target: Descriptor["target"], out: number): number {
    const view = this.#view();
    this.#bytes(out, 64).fill(0);
    view.setBigUint64(out + 8, BigInt(typeof target === "object" ? target.id : 0), true);
    view.setUint8(out + 16, this.#type(target));
    const file = typeof target === "object" && target.type === "file" ? target : undefined;
    view.setBigUint64(out + 24, BigInt(file?.links ?? 1), true);
    view.setBigUint64(out + 32, BigInt(file?.size ?? 0), true);
    if (typeof target === "object") {
      view.setBigUint64(out + 40, target.read, true);
      // The last is the time of a change to what is said of the file, which has none of its own.
      view.setBigUint64(out + 48, target.changed, true);
      view.setBigUint64(out + 56, target.changed, true);
    }
    return E.ok;
  }

  /** Sets a file's times: `flags` say which, and whether to the given time or to now. */
  #setTimes(node: Node | undefined, read: bigint, changed: bigint, flags: number): number {
    if (!node) return E.badf;
    const now = this.#options.files.now();
    if (flags & 1) node.read = read;
    if (flags & 2) node.read = now;
    if (flags & 4) node.changed = changed;
    if (flags & 8) node.changed = now;
    return E.ok;
  }

  #now(clock: number): bigint {
    // 0 is the time of day; 1 a clock that never goes back, 2 and 3 the processor's time.
    return clock === 0 ? this.#timeOfDay() : nanoseconds(performance.now());
  }

  /** Waits for the soonest of the subscribed clocks. Nothing can block here, so it computes. */
  #poll(list: number, events: number, count: number, out: number): number {
    if (count === 0) return E.inval;
    const first = this.#soonest(list, count);
    if (first.until > this.#now(1)) this.#options.beforeSleep?.();
    while (this.#now(1) < first.until);
    return this.#wake(first, events, out);
  }

  /** The subscription that ends first. */
  #soonest(list: number, count: number): { user: bigint; type: number; until: bigint } {
    const view = this.#view();
    const subscriptions = Array.from({ length: count }, (_, i) => {
      const at = list + i * 48;
      const type = view.getUint8(at + 8);
      const user = view.getBigUint64(at, true);
      // A stream never waits.
      if (type !== 0) return { user, type, until: 0n };
      const time = view.getBigUint64(at + 24, true);
      const absolute = (view.getUint16(at + 40, true) & 1) === 1;
      const wait = absolute ? time - this.#now(view.getUint32(at + 16, true)) : time;
      return { user, type, until: this.#now(1) + wait };
    });
    return subscriptions.reduce((a, b) => (b.until < a.until ? b : a));
  }

  /** Tells the module that a subscription has ended. */
  #wake(first: { user: bigint; type: number }, events: number, out: number): number {
    const view = this.#view();
    this.#bytes(events, 32).fill(0);
    view.setBigUint64(events, first.user, true);
    view.setUint8(events + 10, first.type);
    view.setUint32(out, 1, true);
    return E.ok;
  }

  #strings(list: string[]) {
    const encoded = list.map((s) => new TextEncoder().encode(`${s}\0`));
    return {
      sizes: (count: number, size: number) => {
        this.#setSize(count, 0, encoded.length);
        this.#setSize(
          size,
          0,
          encoded.reduce((sum, s) => sum + s.length, 0),
        );
        return E.ok;
      },
      get: (pointers: number, buffer: number) => {
        let at = buffer;
        for (const [i, bytes] of encoded.entries()) {
          this.#setSize(pointers, i, at);
          this.#bytes(at, bytes.length).set(bytes);
          at += bytes.length;
        }
        return E.ok;
      },
    };
  }

  #functions(): Functions {
    const { files } = this.#options;
    const args = this.#strings(this.#options.args);
    const environment = this.#strings(
      Object.entries(this.#options.env ?? {}).map(([name, value]) => `${name}=${value}`),
    );
    const known = (fd: number) => (this.#descriptors.has(fd) ? E.ok : E.badf);
    const unsupported = () => E.notsup;
    /** Gives a name in a directory to a file or directory, or to none. */
    const link = (parent: Directory, name: string, node?: Node) => {
      if (node) parent.entries.set(name, node);
      else parent.entries.delete(name);
      parent.changed = files.now();
    };
    /** Whether `parent` is `node`, or lies in it. */
    const within = (node: Node, parent: Directory): boolean =>
      node === parent ||
      (node.type === "directory" &&
        [...node.entries.values()].some((entry) => within(entry, parent)));
    /** Takes a name from a file; with the last one goes its room. */
    const unlink = (file: File) => {
      if (--file.links === 0) files.room += file.size;
    };
    return {
      args_sizes_get: args.sizes,
      args_get: args.get,
      environ_sizes_get: environment.sizes,
      environ_get: environment.get,
      clock_res_get: (_clock: number, out: number) => {
        this.#view().setBigUint64(out, 1_000n, true);
        return E.ok;
      },
      clock_time_get: (clock: number, _precision: bigint, out: number) => {
        this.#view().setBigUint64(out, this.#now(clock), true);
        return E.ok;
      },
      random_get: (at: number, length: number) => {
        const bytes = this.#bytes(at, length);
        for (let i = 0; i < bytes.length; i += 65_536)
          crypto.getRandomValues(bytes.subarray(i, i + 65_536));
        return E.ok;
      },
      sched_yield: () => E.ok,
      proc_exit: (status: number) => {
        this.exitCode ??= status;
        if (this.#options.throwsAtExit) throw new Error("the module has ended");
        return E.ok;
      },
      poll_oneoff: (list: number, events: number, count: number, out: number) =>
        this.#poll(list, events, count, out),

      fd_close: (fd: number) => (this.#descriptors.delete(fd) ? E.ok : E.badf),
      fd_advise: known,
      fd_allocate: unsupported,
      fd_datasync: known,
      fd_sync: known,
      fd_filestat_set_times: (fd: number, read: bigint, changed: bigint, flags: number) =>
        this.#setTimes(this.#node(fd), read, changed, flags),
      fd_fdstat_set_rights: known,
      fd_renumber: (from: number, to: number) => {
        const descriptor = this.#descriptors.get(from);
        if (!descriptor) return E.badf;
        this.#descriptors.delete(from);
        this.#descriptors.set(to, descriptor);
        return E.ok;
      },
      fd_fdstat_get: (fd: number, out: number) => {
        const descriptor = this.#descriptors.get(fd);
        if (!descriptor) return E.badf;
        const { target, append } = descriptor;
        const view = this.#view();
        this.#bytes(out, 24).fill(0);
        const seeks = typeof target === "object";
        view.setUint8(out, this.#type(target));
        view.setUint16(out + 2, append ? 1 : 0, true);
        view.setBigUint64(out + 8, seeks ? ALL_RIGHTS : ALL_RIGHTS & ~SEEK_AND_TELL, true);
        view.setBigUint64(out + 16, ALL_RIGHTS, true);
        return E.ok;
      },
      fd_fdstat_set_flags: (fd: number, flags: number) => {
        const descriptor = this.#descriptors.get(fd);
        if (!descriptor) return E.badf;
        descriptor.append = (flags & 1) === 1;
        return E.ok;
      },
      fd_filestat_get: (fd: number, out: number) => {
        const descriptor = this.#descriptors.get(fd);
        return descriptor ? this.#stat(descriptor.target, out) : E.badf;
      },
      fd_filestat_set_size: (fd: number, size: bigint) => {
        const file = this.#file(fd);
        if (!file) return E.badf;
        return files.resize(file, Number(size)) ? E.ok : E.nospc;
      },
      fd_prestat_get: (fd: number, out: number) => {
        const name = this.#preopened[fd - 3];
        if (!name) return E.badf;
        this.#view().setUint32(out, 0, true);
        this.#view().setUint32(out + 4, name.length, true);
        return E.ok;
      },
      fd_prestat_dir_name: (fd: number, at: number, length: number) => {
        const name = this.#preopened[fd - 3];
        if (!name) return E.badf;
        this.#bytes(at, length).set(name.subarray(0, length));
        return E.ok;
      },
      fd_read: (fd: number, list: number, count: number, out: number) =>
        this.#read(fd, list, count, undefined, out),
      // The input has no positions, as on Linux: Zig's library asks for them first.
      fd_pread: (fd: number, list: number, count: number, from: bigint, out: number) =>
        this.#descriptors.get(fd)?.target === 0
          ? E.spipe
          : this.#read(fd, list, count, Number(from), out),
      fd_write: (fd: number, list: number, count: number, out: number) =>
        this.#write(fd, list, count, undefined, out),
      fd_pwrite: (fd: number, list: number, count: number, at: bigint, out: number) =>
        this.#write(fd, list, count, Number(at), out),
      fd_seek: (fd: number, offset: bigint, whence: number, out: number) => {
        const descriptor = this.#descriptors.get(fd);
        if (!descriptor) return E.badf;
        const file = this.#file(fd);
        if (!file) return E.spipe;
        const base = [0, descriptor.position, file.size][whence];
        const position = (base ?? Number.NaN) + Number(offset);
        if (!(position >= 0)) return E.inval;
        descriptor.position = position;
        this.#view().setBigUint64(out, BigInt(position), true);
        return E.ok;
      },
      fd_tell: (fd: number, out: number) => {
        const descriptor = this.#descriptors.get(fd);
        if (!descriptor) return E.badf;
        if (!this.#file(fd)) return E.spipe;
        this.#view().setBigUint64(out, BigInt(descriptor.position), true);
        return E.ok;
      },
      fd_readdir: (fd: number, at: number, length: number, cookie: bigint, out: number) => {
        const directory = this.#node(fd);
        if (directory?.type !== "directory") return E.notdir;
        const entries: [string, Node][] = [
          [".", directory],
          ["..", directory],
          ...directory.entries,
        ];
        const buffer = this.#bytes(at, length);
        let used = 0;
        for (const [i, [name, node]] of entries.entries()) {
          if (i < Number(cookie) || used >= length) continue;
          const encoded = new TextEncoder().encode(name);
          const entry = new Uint8Array(24 + encoded.length);
          const view = new DataView(entry.buffer);
          view.setBigUint64(0, BigInt(i + 1), true);
          view.setBigUint64(8, BigInt(node.id), true);
          view.setUint32(16, encoded.length, true);
          view.setUint8(20, TYPE[node.type]);
          entry.set(encoded, 24);
          // An entry that does not fit is cut: the C library then asks again with more room.
          const piece = entry.subarray(0, length - used);
          buffer.set(piece, used);
          used += piece.length;
        }
        this.#view().setUint32(out, used, true);
        return E.ok;
      },

      path_open: (
        fd: number,
        _lookup: number,
        at: number,
        length: number,
        how: number,
        _rights: bigint,
        _inherited: bigint,
        flags: number,
        out: number,
      ) => {
        const path = this.#path(fd, at, length);
        if (!path) return E.noent;
        const has = (flag: number) => (how & flag) !== 0;
        let { node } = path;
        if (!node) {
          if (!has(1)) return E.noent;
          node = files.file(new Uint8Array());
          link(path.parent, path.name, node);
        } else if (has(1) && has(4)) return E.exist;
        if (has(2) && node.type !== "directory") return E.notdir;
        if (has(8) && node.type === "file") files.resize(node, 0);
        let opened = 4;
        while (this.#descriptors.has(opened)) opened++;
        this.#descriptors.set(opened, { target: node, position: 0, append: (flags & 1) === 1 });
        this.#view().setUint32(out, opened, true);
        return E.ok;
      },
      path_filestat_get: (fd: number, _lookup: number, at: number, length: number, out: number) => {
        const node = this.#path(fd, at, length)?.node;
        return node ? this.#stat(node, out) : E.noent;
      },
      path_filestat_set_times: (
        fd: number,
        _lookup: number,
        at: number,
        length: number,
        read: bigint,
        changed: bigint,
        flags: number,
      ) => {
        const node = this.#path(fd, at, length)?.node;
        return node ? this.#setTimes(node, read, changed, flags) : E.noent;
      },
      path_create_directory: (fd: number, at: number, length: number) => {
        const path = this.#path(fd, at, length);
        if (!path) return E.noent;
        if (path.node) return E.exist;
        link(path.parent, path.name, files.directory());
        return E.ok;
      },
      path_remove_directory: (fd: number, at: number, length: number) => {
        const path = this.#path(fd, at, length);
        if (!path?.node) return E.noent;
        if (path.node.type !== "directory") return E.notdir;
        if (path.name === "") return E.inval;
        if (path.node.entries.size > 0) return E.notempty;
        link(path.parent, path.name);
        return E.ok;
      },
      path_unlink_file: (fd: number, at: number, length: number) => {
        const path = this.#path(fd, at, length);
        if (!path?.node) return E.noent;
        if (path.node.type === "directory") return E.isdir;
        unlink(path.node);
        link(path.parent, path.name);
        return E.ok;
      },
      path_rename: (
        fromFd: number,
        fromAt: number,
        fromLength: number,
        toFd: number,
        toAt: number,
        toLength: number,
      ) => {
        const from = this.#path(fromFd, fromAt, fromLength);
        const to = this.#path(toFd, toAt, toLength);
        if (!from?.node || !to) return E.noent;
        if (from.node === to.node) return E.ok;
        if (from.name === "" || to.name === "" || within(from.node, to.parent)) return E.inval;
        if (to.node?.type === "directory") {
          if (from.node.type !== "directory") return E.isdir;
          if (to.node.entries.size > 0) return E.notempty;
        } else if (to.node) {
          if (from.node.type === "directory") return E.notdir;
          unlink(to.node);
        }
        link(from.parent, from.name);
        link(to.parent, to.name, from.node);
        return E.ok;
      },
      path_link: (
        fromFd: number,
        _lookup: number,
        fromAt: number,
        fromLength: number,
        toFd: number,
        toAt: number,
        toLength: number,
      ) => {
        const from = this.#path(fromFd, fromAt, fromLength);
        const to = this.#path(toFd, toAt, toLength);
        if (!from?.node || !to) return E.noent;
        if (from.node.type === "directory") return E.perm;
        if (to.node) return E.exist;
        from.node.links++;
        link(to.parent, to.name, from.node);
        return E.ok;
      },
      // There are no symbolic links: none can be made, and nothing is one.
      path_symlink: unsupported,
      path_readlink: () => E.inval,
      sock_accept: unsupported,
      sock_recv: unsupported,
      sock_send: unsupported,
      sock_shutdown: unsupported,
    };
  }
}
