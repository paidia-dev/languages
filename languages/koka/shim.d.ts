/**
 * The part of @bjorn3/browser_wasi_shim (an in-memory WASI for browsers,
 * MIT OR Apache-2.0) that the workers of Koka, Agda, Ruby and TypeScript use. Nix fetches the package by
 * hash and links it where the build resolves it (modules/languages/koka.nix),
 * so it is not an npm dependency of this repository and its own typings are
 * not here.
 */
declare module "@bjorn3/browser_wasi_shim" {
  export abstract class Fd {}
  export abstract class Inode {}

  export class File extends Inode {
    data: Uint8Array;
    constructor(data: ArrayBuffer | Uint8Array | number[]);
  }

  export class Directory extends Inode {
    contents: Map<string, Inode>;
    constructor(contents: Map<string, Inode> | [string, Inode][]);
  }

  export class OpenFile extends Fd {
    constructor(file: File);
  }

  export class PreopenDirectory extends Fd {
    constructor(name: string, contents: Map<string, Inode>);
  }

  export class ConsoleStdout extends Fd {
    constructor(write: (buffer: Uint8Array) => void);
    fd_fdstat_get(): { ret: number; fdstat: { fs_filetype: number } };
    static lineBuffered(write: (line: string) => void): ConsoleStdout;
  }

  /** Thrown by `start` when the program exits. */
  export class WASIProcExit extends Error {
    readonly code: number;
  }

  export class WASI {
    wasiImport: Record<string, (...args: never[]) => unknown>;
    constructor(args: string[], env: string[], fds: Fd[], options?: { debug?: boolean });
    start(instance: WebAssembly.Instance): number;
    initialize(instance: WebAssembly.Instance): void;
  }
}
