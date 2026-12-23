/**
 * An in-memory file system with the part of Node.js's `fs` that Go's js port calls: Go's own
 * `wasm_exec.js` takes the system from `globalThis.fs`, `process` and `path`, and in a browser
 * gives stubs that refuse everything. The compiler, the linker, the language server and the
 * reader's program run on this one (./process.ts).
 *
 * Every call answers its callback before it returns, except a read of standard input, which
 * answers when the input comes. A file's bytes may be a view of a larger buffer (a pack of the
 * standard library, ./library.ts): they are copied only when written to. Links, owners and
 * permissions are not kept: a program is alone here.
 */

interface FileNode {
  kind: "file";
  /** The bytes, and room to grow after `size`. */
  data: Uint8Array;
  size: number;
  /** Whether `data` is the file's own, to write into. */
  owned: boolean;
  mode: number;
  mtime: number;
  ino: number;
  /** Hears each write to it. */
  told?: (bytes: Uint8Array) => void;
}

interface DirectoryNode {
  kind: "directory";
  entries: Map<string, Node>;
  mode: number;
  mtime: number;
  ino: number;
}

type Node = FileNode | DirectoryNode;

type Callback = (error: Error | null, value?: unknown) => void;

/** Standard input, output and error of a process. */
export interface Stdio {
  /** The next bytes of standard input, at most `max`; none at its end. */
  read(max: number): Promise<Uint8Array>;
  write(stream: 1 | 2, bytes: Uint8Array): void;
}

/** `open`'s flags, by Linux's values; Go reads them from `fs.constants`. */
const constants = {
  O_RDONLY: 0,
  O_WRONLY: 1,
  O_RDWR: 2,
  O_CREAT: 0o100,
  O_EXCL: 0o200,
  O_TRUNC: 0o1000,
  O_APPEND: 0o2000,
  O_DIRECTORY: 0o200000,
};

/** The bits of the flags that say whether a file is read, written or both. */
const O_ACCMODE = 3;

const S_IFREG = 0o100000;
const S_IFDIR = 0o040000;
const S_IFCHR = 0o020000;

/** An error as Node.js gives it: Go reads its `code`. */
function failure(code: string, path = ""): Error {
  return Object.assign(new Error(`${code}: ${path}`), { code });
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class Files {
  #ino = 1;
  readonly #root: DirectoryNode = this.#directory();

  #directory(): DirectoryNode {
    return {
      kind: "directory",
      entries: new Map(),
      mode: 0o755,
      mtime: Date.now(),
      ino: this.#ino++,
    };
  }

  /** The names of an absolute path, `.` and `..` resolved. */
  #names(path: string): string[] {
    const names: string[] = [];
    for (const name of path.split("/")) {
      if (name === "..") names.pop();
      else if (name !== "" && name !== ".") names.push(name);
    }
    return names;
  }

  #lookup(path: string): Node | undefined {
    let node: Node = this.#root;
    for (const name of this.#names(path)) {
      if (node.kind !== "directory") return undefined;
      const next = node.entries.get(name);
      if (next === undefined) return undefined;
      node = next;
    }
    return node;
  }

  #find(path: string): Node {
    const node = this.#lookup(path);
    if (node === undefined) throw failure("ENOENT", path);
    return node;
  }

  /** The directory a path is in, and its name there. */
  #place(path: string): { parent: DirectoryNode; name: string } {
    const names = this.#names(path);
    const name = names.pop();
    if (name === undefined) throw failure("EINVAL", path);
    const parent = this.#find(`/${names.join("/")}`);
    if (parent.kind !== "directory") throw failure("ENOTDIR", path);
    return { parent, name };
  }

  /** Writes a file whole, with the directories it is in. The bytes are not copied. */
  write(path: string, content: Uint8Array | string): void {
    const names = this.#names(path);
    const name = names.pop();
    if (name === undefined) throw failure("EINVAL", path);
    let directory = this.#root;
    for (const step of names) {
      let next = directory.entries.get(step);
      if (next === undefined) {
        next = this.#directory();
        directory.entries.set(step, next);
      }
      if (next.kind !== "directory") throw failure("ENOTDIR", path);
      directory = next;
    }
    const data = typeof content === "string" ? encoder.encode(content) : content;
    directory.entries.set(name, {
      kind: "file",
      data,
      size: data.length,
      owned: false,
      mode: 0o644,
      mtime: Date.now(),
      ino: this.#ino++,
    });
  }

  /** Makes an empty file each write to which `told` hears at once, while the program goes on. */
  watch(path: string, told: (bytes: Uint8Array) => void): void {
    this.write(path, "");
    const node = this.#lookup(path);
    if (node?.kind === "file") node.told = told;
  }

  /** Makes a directory, with those it is in. */
  makeDirectory(path: string): void {
    let directory = this.#root;
    for (const step of this.#names(path)) {
      let next = directory.entries.get(step);
      if (next === undefined) {
        next = this.#directory();
        directory.entries.set(step, next);
      }
      if (next.kind !== "directory") throw failure("ENOTDIR", path);
      directory = next;
    }
  }

  /** A file's bytes, or nothing if there is no such file. */
  read(path: string): Uint8Array | undefined {
    const node = this.#lookup(path);
    return node?.kind === "file" ? node.data.subarray(0, node.size) : undefined;
  }

  readText(path: string): string | undefined {
    const bytes = this.read(path);
    return bytes && decoder.decode(bytes);
  }

  /** The paths of the files under a directory, relative to it, in order. */
  list(path: string): string[] {
    const under = (node: Node | undefined, prefix: string): string[] =>
      node?.kind === "directory"
        ? [...node.entries].flatMap(([name, entry]) =>
            entry.kind === "file" ? [prefix + name] : under(entry, `${prefix}${name}/`),
          )
        : [];
    return under(this.#lookup(path), "").sort();
  }

  #resize(file: FileNode, size: number): void {
    if (!file.owned || size > file.data.length) {
      const data = new Uint8Array(Math.max(size, file.owned ? file.data.length * 2 : size));
      data.set(file.data.subarray(0, Math.min(file.size, size)));
      file.data = data;
      file.owned = true;
    } else if (size < file.size) file.data.fill(0, size, file.size);
    file.size = size;
    file.mtime = Date.now();
  }

  /** What Go's `wasm_exec.js` looks for on `globalThis`, for a process started in `cwd`. */
  system(stdio: Stdio, cwd: string) {
    let current = cwd;
    const absolute = (path: string) =>
      `/${this.#names(path.startsWith("/") ? path : `${current}/${path}`).join("/")}`;

    interface Open {
      node: Node;
      position: number;
      /** `O_RDONLY`, `O_WRONLY` or `O_RDWR`. */
      access: number;
      append: boolean;
    }
    const opened = new Map<number, Open>();
    const descriptor = (fd: number): Open => {
      const file = opened.get(fd);
      if (file === undefined) throw failure("EBADF");
      return file;
    };
    const fileOf = (fd: number): Open & { node: FileNode } => {
      const file = descriptor(fd);
      if (file.node.kind !== "file") throw failure("EISDIR");
      return file as Open & { node: FileNode };
    };

    const stat = (node: Node | "stream") => {
      const [mode, size, mtime, ino] =
        node === "stream"
          ? [S_IFCHR | 0o620, 0, 0, 0]
          : node.kind === "file"
            ? [S_IFREG | node.mode, node.size, node.mtime, node.ino]
            : [S_IFDIR | node.mode, 0, node.mtime, node.ino];
      return {
        dev: 1,
        ino,
        mode,
        nlink: 1,
        uid: 0,
        gid: 0,
        rdev: 0,
        size,
        blksize: 4096,
        blocks: Math.ceil(size / 512),
        atimeMs: mtime,
        mtimeMs: mtime,
        ctimeMs: mtime,
        isDirectory: () => node !== "stream" && node.kind === "directory",
      };
    };

    const write = (fd: number, bytes: Uint8Array, position: number | null): number => {
      if (fd === 1 || fd === 2) {
        stdio.write(fd, bytes);
        return bytes.length;
      }
      const file = fileOf(fd);
      if (file.access === constants.O_RDONLY) throw failure("EBADF");
      const { node } = file;
      const at = file.append ? node.size : (position ?? file.position);
      if (!node.owned || at + bytes.length > node.size)
        this.#resize(node, Math.max(node.size, at + bytes.length));
      node.data.set(bytes, at);
      node.mtime = Date.now();
      node.told?.(bytes);
      if (position === null) file.position = at + bytes.length;
      return bytes.length;
    };

    const remove = (path: string, kind: Node["kind"]) => {
      const { parent, name } = this.#place(absolute(path));
      const node = parent.entries.get(name);
      if (node === undefined) throw failure("ENOENT", path);
      if (node.kind !== kind) throw failure(kind === "file" ? "EISDIR" : "ENOTDIR", path);
      if (node.kind === "directory" && node.entries.size > 0) throw failure("ENOTEMPTY", path);
      parent.entries.delete(name);
    };

    /** A call with its callback last: answered with what `act` returns, or its error. */
    const call =
      <A extends unknown[]>(act: (...args: A) => unknown) =>
      (...args: [...A, Callback]) => {
        const callback = args.pop() as Callback;
        let value: unknown;
        try {
          value = act(...(args as unknown as A));
        } catch (error) {
          callback(error as Error);
          return;
        }
        callback(null, value);
      };
    const unsupported = call(() => {
      throw failure("ENOSYS");
    });
    /** Kept by no one here, so accepted. */
    const ignored = call((_path: string) => undefined);

    const fs = {
      constants,
      open: call((path: string, flags: number, mode: number) => {
        const full = absolute(path);
        let node = this.#lookup(full);
        if (node === undefined) {
          if ((flags & constants.O_CREAT) === 0) throw failure("ENOENT", path);
          const { parent, name } = this.#place(full);
          node = {
            kind: "file",
            data: new Uint8Array(0),
            size: 0,
            owned: true,
            mode: mode & 0o777,
            mtime: Date.now(),
            ino: this.#ino++,
          };
          parent.entries.set(name, node);
        } else {
          if ((flags & constants.O_CREAT) !== 0 && (flags & constants.O_EXCL) !== 0)
            throw failure("EEXIST", path);
          const writes = (flags & O_ACCMODE) !== constants.O_RDONLY;
          if (node.kind === "directory" && writes) throw failure("EISDIR", path);
          if (node.kind === "file" && (flags & constants.O_DIRECTORY) !== 0)
            throw failure("ENOTDIR", path);
          if (node.kind === "file" && (flags & constants.O_TRUNC) !== 0) this.#resize(node, 0);
        }
        let fd = 3;
        while (opened.has(fd)) fd++;
        opened.set(fd, {
          node,
          position: 0,
          access: flags & O_ACCMODE,
          append: (flags & constants.O_APPEND) !== 0,
        });
        return fd;
      }),
      close: call((fd: number) => {
        if (fd > 2 && !opened.delete(fd)) throw failure("EBADF");
      }),
      read(
        fd: number,
        buffer: Uint8Array,
        offset: number,
        length: number,
        position: number | null,
        callback: Callback,
      ) {
        if (fd === 0) {
          stdio.read(length).then(
            (bytes) => {
              buffer.set(bytes, offset);
              callback(null, bytes.length);
            },
            () => callback(failure("EIO")),
          );
          return;
        }
        call(() => {
          const file = fileOf(fd);
          if (file.access === constants.O_WRONLY) throw failure("EBADF");
          const at = position ?? file.position;
          const bytes = file.node.data.subarray(at, Math.min(at + length, file.node.size));
          buffer.set(bytes, offset);
          if (position === null) file.position = at + bytes.length;
          return bytes.length;
        })(callback);
      },
      write: call(
        (fd: number, buffer: Uint8Array, offset: number, length: number, at: number | null) =>
          write(fd, buffer.subarray(offset, offset + length), at),
      ),
      /** The runtime's own writes (a panic's), which it does not wait for. */
      writeSync: (fd: number, bytes: Uint8Array) => write(fd, bytes, null),
      fstat: call((fd: number) => stat(fd <= 2 ? "stream" : descriptor(fd).node)),
      stat: call((path: string) => stat(this.#find(absolute(path)))),
      lstat: call((path: string) => stat(this.#find(absolute(path)))),
      readdir: call((path: string) => {
        const node = this.#find(absolute(path));
        if (node.kind !== "directory") throw failure("ENOTDIR", path);
        return [...node.entries.keys()].sort();
      }),
      mkdir: call((path: string, mode: number) => {
        const { parent, name } = this.#place(absolute(path));
        if (parent.entries.has(name)) throw failure("EEXIST", path);
        parent.entries.set(name, { ...this.#directory(), mode: mode & 0o777 });
      }),
      unlink: call((path: string) => remove(path, "file")),
      rmdir: call((path: string) => remove(path, "directory")),
      rename: call((from: string, to: string) => {
        const source = this.#place(absolute(from));
        const target = this.#place(absolute(to));
        const node = source.parent.entries.get(source.name);
        if (node === undefined) throw failure("ENOENT", from);
        if (`${absolute(to)}/`.startsWith(`${absolute(from)}/`) && node.kind === "directory")
          throw failure("EINVAL", to);
        const there = target.parent.entries.get(target.name);
        if (there !== undefined && there !== node) {
          if (there.kind !== node.kind)
            throw failure(there.kind === "directory" ? "EISDIR" : "ENOTDIR", to);
          if (there.kind === "directory" && there.entries.size > 0) throw failure("ENOTEMPTY", to);
        }
        source.parent.entries.delete(source.name);
        target.parent.entries.set(target.name, node);
      }),
      truncate: call((path: string, size: number) => {
        const node = this.#find(absolute(path));
        if (node.kind !== "file") throw failure("EISDIR", path);
        this.#resize(node, size);
      }),
      ftruncate: call((fd: number, size: number) => {
        const { node, access } = fileOf(fd);
        if (access === constants.O_RDONLY) throw failure("EINVAL");
        this.#resize(node, size);
      }),
      utimes: call((path: string, _atime: number, mtime: number) => {
        this.#find(absolute(path)).mtime = mtime * 1000;
      }),
      chmod: call((path: string, mode: number) => {
        this.#find(absolute(path)).mode = mode & 0o777;
      }),
      fchmod: call((fd: number, mode: number) => {
        descriptor(fd).node.mode = mode & 0o777;
      }),
      fsync: ignored,
      chown: unsupported,
      fchown: unsupported,
      lchown: unsupported,
      link: unsupported,
      symlink: unsupported,
      readlink: call((path: string) => {
        this.#find(absolute(path));
        throw failure("EINVAL", path);
      }),
    };

    const process = {
      // `net/http` asks this name: under Node.js its client talks to the servers of the program
      // itself, on Go's own network in memory, and otherwise calls `fetch`, which the frame refuses
      // unless the site lists origins.
      argv0: "node",
      pid: 1,
      ppid: 0,
      getuid: () => 0,
      geteuid: () => 0,
      getgid: () => 0,
      getegid: () => 0,
      getgroups: () => [] as number[],
      umask: () => 0o022,
      cwd: () => current,
      chdir: (path: string) => {
        const full = absolute(path);
        if (this.#find(full).kind !== "directory") throw failure("ENOTDIR", path);
        current = full;
      },
    };
    return { fs, process, path: { resolve: absolute } };
  }
}
