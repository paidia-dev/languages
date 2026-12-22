/**
 * R's own files for an instance of its module: the package's bundles, mounted for reading. Every instance
 * shares them, so that starting one copies nothing.
 *
 * `files.json` lists every file and the bundle that holds it, so R sees all of them from the start.
 * What a program may not need is a bundle of its own (the graphics, a library), and opening a file of
 * one that is not loaded throws `Missing`: the run worker loads it and starts the program again.
 */

/** `files.json`, which `_r/bundle.py` writes. */
export interface Listing {
  /** Each bundle's file in the package, by its name. */
  bundles: Record<string, string>;
  /** Path below `/usr`, bundle, place in it, size. In order: a directory's files together. */
  files: [path: string, bundle: string, offset: number, size: number][];
}

/** A file of a bundle that is not loaded was asked for. */
export class Missing extends Error {
  readonly bundle: string;
  constructor(bundle: string) {
    super(`the bundle ${bundle} is not loaded`);
    this.bundle = bundle;
  }
}

export interface Node {
  name: string;
  mode: number;
  node_ops: object;
  stream_ops: object;
  contents: Record<string, Node>;
  file: Listing["files"][number];
}

interface Stream {
  node: Node;
  position: number;
}

/** What this file uses of Emscripten's file system. */
export interface NodeSystem {
  createNode(parent: Node | null, name: string, mode: number, device: number): Node;
  mkdirTree(path: string): void;
  mount(type: object, options: object, path: string): void;
  ErrnoError: new (errno: number) => Error;
  readFile(path: string, options?: { encoding?: string }): unknown;
}

// Emscripten's (WASI's) numbers.
const EINVAL = 28;
const ENOENT = 44;
const EROFS = 69;

const DIRECTORY = 0o040555;
const FILE = 0o100444;

/** The loaded bundles, and the shared libraries in them, compiled once. */
export class Bundles {
  readonly listing: Listing;
  /** The bundle that a program asked for last and that is not loaded. */
  missing?: string;
  readonly #loaded = new Map<string, Uint8Array<ArrayBuffer>>();
  readonly #modules = new Map<string, WebAssembly.Module>();

  constructor(listing: Listing) {
    this.listing = listing;
  }

  has(bundle: string): boolean {
    return this.#loaded.has(bundle);
  }

  /** Takes a bundle's bytes, and compiles the shared libraries in it. */
  async add(bundle: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    await Promise.all(
      this.listing.files.map(async ([path, name, offset, size]) => {
        if (name === bundle && path.endsWith(".so"))
          this.#modules.set(path, await WebAssembly.compile(bytes.subarray(offset, offset + size)));
      }),
    );
    this.#loaded.set(bundle, bytes);
  }

  /** The bytes of a file, or `Missing`. */
  read([, bundle, offset, size]: Listing["files"][number]): Uint8Array<ArrayBuffer> {
    const bytes = this.#loaded.get(bundle);
    if (bytes === undefined) {
      this.missing = bundle;
      throw new Missing(bundle);
    }
    return bytes.subarray(offset, offset + size);
  }

  /** Mounts the files at `root`. */
  mount(fs: NodeSystem, root: string): void {
    const read = (file: Listing["files"][number]) => this.read(file);
    const refuse = () => {
      throw new fs.ErrnoError(EROFS);
    };
    const attributes = (node: Node, size: number) => ({
      dev: 1,
      ino: 1,
      mode: node.mode,
      nlink: 1,
      uid: 0,
      gid: 0,
      rdev: 0,
      size,
      atime: new Date(0),
      mtime: new Date(0),
      ctime: new Date(0),
      blksize: 4096,
      blocks: Math.ceil(size / 4096),
    });
    const change = {
      setattr: refuse,
      mknod: refuse,
      rename: refuse,
      unlink: refuse,
      rmdir: refuse,
      symlink: refuse,
    };
    const directory = {
      ...change,
      getattr: (node: Node) => attributes(node, 4096),
      lookup() {
        throw new fs.ErrnoError(ENOENT);
      },
      readdir: (node: Node) => [".", "..", ...Object.keys(node.contents)],
    };
    // Looking whether a package is there does not load it.
    const file = { ...change, getattr: (node: Node) => attributes(node, node.file[3]) };
    const seek = (stream: Stream, offset: number, whence: number): number => {
      const end = stream.node.mode === FILE ? stream.node.file[3] : 0;
      const from = whence === 1 ? stream.position : whence === 2 ? end : 0;
      if (from + offset < 0) throw new fs.ErrnoError(EINVAL);
      return from + offset;
    };
    const stream = {
      open(stream: Stream) {
        read(stream.node.file);
      },
      read(
        stream: Stream,
        buffer: Uint8Array,
        offset: number,
        length: number,
        position: number,
      ): number {
        const bytes = read(stream.node.file).subarray(position, position + length);
        buffer.set(bytes, offset);
        return bytes.length;
      },
      llseek: seek,
    };

    const make = (parent: Node | null, name: string, mode: number): Node => {
      const node = fs.createNode(parent, name, mode, 0);
      node.contents = {};
      node.node_ops = mode === DIRECTORY ? directory : file;
      // Emscripten lists a directory by its position too.
      node.stream_ops = mode === DIRECTORY ? { llseek: seek } : stream;
      if (parent !== null) parent.contents[name] = node;
      return node;
    };
    const type = {
      mount: () => {
        const top = make(null, "/", DIRECTORY);
        for (const entry of this.listing.files) {
          const path = entry[0].split("/");
          const name = path.pop() as string;
          let at = top;
          for (const part of path) at = at.contents[part] ?? make(at, part, DIRECTORY);
          make(at, name, FILE).file = entry;
        }
        return top;
      },
    };
    fs.mkdirTree(root);
    fs.mount(type, {}, root);

    // Emscripten's loader of shared libraries reads the file and compiles it; it takes a compiled one too.
    const readFile = fs.readFile.bind(fs);
    fs.readFile = (path, options) =>
      (path.startsWith(`${root}/`) && this.#modules.get(path.slice(root.length + 1))) ||
      readFile(path, options);
  }
}
