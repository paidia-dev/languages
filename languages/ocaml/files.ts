/**
 * The files of an OCaml program: a tree in memory, behind the part of Node.js that the runtimes of
 * js_of_ocaml and wasm_of_ocaml use where there is one (`process`, `require("node:fs")`). Both
 * toplevels read and write through it, so a program finds the same files, and the same words for
 * a file operation that fails, in each. A file is there for the runs of one session, or for one run
 * without a session, and so is a channel that the program left open.
 *
 * `process.browser` tells the WebAssembly loader to fetch its modules all the same
 * (modules/languages/_ocaml/js_of_ocaml-page.patch).
 */

/** Where a program starts: not under /static, where js_of_ocaml mounts files of its own. */
const HOME = "/home";
const TEMPORARY = "/tmp";

type Node = { data: Uint8Array; size: number } | Map<string, Node>;
type FileNode = Exclude<Node, Map<string, Node>>;

interface Open {
  /** The files that `file` is one of. */
  files: Files;
  file: FileNode;
  position: number;
  append: boolean;
}

const constants = {
  F_OK: 0,
  X_OK: 1,
  W_OK: 2,
  R_OK: 4,
  O_RDONLY: 0,
  O_WRONLY: 1,
  O_RDWR: 2,
  O_CREAT: 0o100,
  O_EXCL: 0o200,
  O_NOCTTY: 0o400,
  O_TRUNC: 0o1000,
  O_APPEND: 0o2000,
  O_NONBLOCK: 0o4000,
  O_DSYNC: 0o10000,
  O_SYNC: 0o4010000,
};

const MESSAGES = {
  EBADF: "Bad file descriptor",
  EEXIST: "File exists",
  EINVAL: "Invalid argument",
  EISDIR: "Is a directory",
  ENOENT: "No such file or directory",
  ENOTDIR: "Not a directory",
  ENOTEMPTY: "Directory not empty",
};

/** What a failed operation throws; a `Sys_error` in OCaml, with these words. */
class FileError extends Error {
  readonly code: keyof typeof MESSAGES;
  readonly path: string | undefined;
  constructor(code: keyof typeof MESSAGES, path?: string) {
    super(MESSAGES[code]);
    this.code = code;
    this.path = path;
  }
  override toString(): string {
    return this.path === undefined ? this.message : `${this.path}: ${this.message}`;
  }
}

/** What a call of `exit` throws, so that the program stops there. */
class Exit extends Error {
  override toString(): string {
    return "exit";
  }
}

/** The files of a session, and where its program is. */
export class Files {
  readonly root: Map<string, Node> = new Map([
    [HOME.slice(1), new Map()],
    // Where `Filename.temp_file` puts one.
    [TEMPORARY.slice(1), new Map()],
  ]);
  /** Where the program is; the toplevel takes it back there when a session goes on. */
  cwd = HOME;

  /** `path` from the root, without `.` and `..`. */
  absolute(path: string): string {
    const parts: string[] = [];
    for (const part of (path.startsWith("/") ? path : `${this.cwd}/${path}`).split("/"))
      if (part === "..") parts.pop();
      else if (part !== "" && part !== ".") parts.push(part);
    return `/${parts.join("/")}`;
  }

  /** `path` in the error is from where the program is: js_of_ocaml asks with the whole path. */
  error(code: keyof typeof MESSAGES, path: string): FileError {
    if (path === "") return new FileError(code, path);
    const whole = this.absolute(path);
    if (whole === this.cwd) return new FileError(code, ".");
    const here = this.cwd === "/" ? "/" : `${this.cwd}/`;
    return new FileError(code, whole.startsWith(here) ? whole.slice(here.length) : whole);
  }

  /** Closes what is open of these files, once no program can use them again. */
  close(): void {
    for (const [fd, { files }] of open) if (files === this) open.delete(fd);
  }

  /** What `path` names, if anything. */
  find(path: string): Node | undefined {
    let node: Node | undefined = path === "" ? undefined : this.root;
    for (const part of this.absolute(path).split("/").slice(1)) {
      if (part === "") continue;
      if (!(node instanceof Map)) return undefined;
      node = node.get(part);
    }
    return node;
  }

  get(path: string): Node {
    const node = this.find(path);
    if (node === undefined) throw this.error("ENOENT", path);
    return node;
  }

  directory(path: string): Map<string, Node> {
    const node = this.get(path);
    if (!(node instanceof Map)) throw this.error("ENOTDIR", path);
    return node;
  }

  /** The directory that holds `path`, and its name there. */
  parent(path: string): [Map<string, Node>, string] {
    const absolute = this.absolute(path);
    const cut = absolute.lastIndexOf("/");
    const directory = path === "" ? undefined : this.find(absolute.slice(0, cut) || "/");
    if (directory === undefined) throw this.error("ENOENT", path);
    if (!(directory instanceof Map)) throw this.error("ENOTDIR", path);
    return [directory, absolute.slice(cut + 1)];
  }
}

/** What is open, of every session: a channel writes to its own file, whichever session runs. */
const open = new Map<number, Open>();
let files = new Files();
let descriptor = 2;
let exited: number | undefined;
/** The standard input, what is read of it, and who hears of a read at its end. */
let input = new Uint8Array();
let taken = 0;
let atEnd: (() => void) | undefined;

const opened = (fd: number): Open => {
  const found = open.get(fd);
  if (!found) throw new FileError("EBADF");
  return found;
};

const resize = (file: FileNode, size: number): void => {
  if (size > file.data.length) {
    const data = new Uint8Array(Math.max(size, 2 * file.data.length));
    data.set(file.data.subarray(0, file.size));
    file.data = data;
  }
  // What a shorter file held does not come back when it grows.
  if (size < file.size) file.data.fill(0, size, file.size);
  file.size = size;
};

const stats = (node: Node | undefined) => ({
  isFile: () => node !== undefined && !(node instanceof Map),
  isDirectory: () => node instanceof Map,
  isCharacterDevice: () => node === undefined,
  isBlockDevice: () => false,
  isSymbolicLink: () => false,
  isFIFO: () => false,
  isSocket: () => false,
  size: node === undefined || node instanceof Map ? 0 : node.size,
});

const fs = {
  constants,
  openSync(path: string, flags: number): number {
    let node = files.find(path);
    if (node === undefined) {
      const [directory, name] = files.parent(path);
      if (!(flags & constants.O_CREAT)) throw files.error("ENOENT", path);
      node = { data: new Uint8Array(0), size: 0 };
      directory.set(name, node);
    } else if (flags & constants.O_CREAT && flags & constants.O_EXCL) {
      throw files.error("EEXIST", path);
    }
    if (node instanceof Map) throw files.error("EISDIR", path);
    if (flags & constants.O_TRUNC) resize(node, 0);
    open.set(++descriptor, {
      files,
      file: node,
      position: 0,
      append: (flags & constants.O_APPEND) !== 0,
    });
    return descriptor;
  },
  closeSync(fd: number): void {
    opened(fd);
    open.delete(fd);
  },
  /** `at`, a place in the file, is a BigInt from wasm_of_ocaml after a seek. */
  readSync(
    fd: number,
    into: Uint8Array,
    offset: number,
    length: number,
    at?: number | bigint | null,
  ): number {
    if (fd === 0) {
      if (taken === input.length) atEnd?.();
      const bytes = input.subarray(taken, taken + length);
      into.set(bytes, offset);
      taken += bytes.length;
      return bytes.length;
    }
    const from = opened(fd);
    const start = Number(at ?? from.position);
    const bytes = from.file.data.subarray(start, Math.min(start + length, from.file.size));
    into.set(bytes, offset);
    if (at === undefined || at === null) from.position = start + bytes.length;
    return bytes.length;
  },
  writeSync(fd: number, from: Uint8Array, offset: number, length: number, at?: number | null) {
    // The toplevel takes what stdout and stderr get before it comes here.
    if (fd === 1 || fd === 2) return length;
    const into = opened(fd);
    const start = into.append ? into.file.size : (at ?? into.position);
    if (start + length > into.file.size) resize(into.file, start + length);
    into.file.data.set(from.subarray(offset, offset + length), start);
    if (at === undefined || at === null) into.position = start + length;
    return length;
  },
  fsyncSync(): void {},
  fstatSync(fd: number, options?: { bigint?: boolean }) {
    const found = stats(fd <= 2 ? undefined : opened(fd).file);
    return options?.bigint ? { ...found, size: BigInt(found.size) } : found;
  },
  ftruncateSync: (fd: number, size: number): void => resize(opened(fd).file, size),
  truncateSync(path: string, size: number): void {
    const node = files.get(path);
    if (node instanceof Map) throw files.error("EISDIR", path);
    resize(node, size);
  },
  existsSync: (path: string): boolean => files.find(path) !== undefined,
  accessSync: (path: string): void => void files.get(path),
  statSync: (path: string) => stats(files.get(path)),
  lstatSync: (path: string) => stats(files.get(path)),
  chmodSync: (path: string): void => void files.get(path),
  utimesSync: (path: string): void => void files.get(path),
  readdirSync: (path: string): string[] => [...files.directory(path).keys()].sort(),
  mkdirSync(path: string): void {
    if (files.find(path)) throw files.error("EEXIST", path);
    const [directory, name] = files.parent(path);
    directory.set(name, new Map());
  },
  rmdirSync(path: string): void {
    if (files.directory(path).size > 0) throw files.error("ENOTEMPTY", path);
    const [directory, name] = files.parent(path);
    directory.delete(name);
  },
  unlinkSync(path: string): void {
    if (files.get(path) instanceof Map) throw files.error("EISDIR", path);
    const [directory, name] = files.parent(path);
    directory.delete(name);
  },
  renameSync(from: string, to: string): void {
    const node = files.get(from);
    if (files.absolute(from) === files.absolute(to)) return;
    if (node instanceof Map) {
      if (files.absolute(to).startsWith(`${files.absolute(from)}/`))
        throw files.error("EINVAL", from);
      const there = files.find(to);
      if (there && files.directory(to).size > 0) throw files.error("ENOTEMPTY", to);
    } else if (files.find(to) instanceof Map) throw files.error("EISDIR", to);
    const [target, name] = files.parent(to);
    const [source, old] = files.parent(from);
    source.delete(old);
    target.set(name, node);
  },
};

const modules: Record<string, unknown> = {
  "node:fs": fs,
  "node:os": { tmpdir: () => TEMPORARY },
  "node:tty": { isatty: () => false },
  "node:child_process": {
    // As a shell that does not find the command.
    spawnSync: () => ({ status: 127 }),
  },
};

const process = {
  browser: true,
  versions: { node: "24" },
  platform: "linux",
  env: {},
  argv: ["", "a.out"],
  cwd: () => files.cwd,
  chdir(path: string): void {
    files.directory(path);
    files.cwd = files.absolute(path);
  },
  exit(status: number): never {
    // The first one counts: a handler of the program's that catches every exception catches this.
    exited ??= status & 255;
    throw new Exit();
  },
};

/** Puts the stand-in on the worker's global scope. Call it before a runtime is loaded. */
export function install(): void {
  Object.defineProperty(globalThis, "process", { value: process, configurable: true });
  Object.defineProperty(globalThis, "require", {
    value: (name: string) => modules[name],
    configurable: true,
  });
}

/** Gives the program these files. */
export function use(next: Files): void {
  files = next;
}

/**
 * Gives the program its standard input, which without a text is at its end, and its arguments, the
 * program's name first. wasm_of_ocaml's runtime reads them here each time; `Toploop.override_sys_argv`
 * changes nothing there, and in js_of_ocaml's it is what counts.
 */
export function feed(args: readonly string[], text = "", onEnd?: () => void): void {
  process.argv = ["", ...args];
  input = new TextEncoder().encode(text);
  taken = 0;
  atEnd = onEnd;
}

/** Whether the program has called `exit` since the last `takeExit`. */
export const stopped = (): boolean => exited !== undefined;

/** The status of the first `exit` since the last call, if there was one. */
export function takeExit(): number | undefined {
  const status = exited;
  exited = undefined;
  return status;
}
