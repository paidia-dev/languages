/**
 * The part of @bjorn3/browser_wasi_shim (an in-memory WASI for browsers,
 * MIT OR Apache-2.0) that the workers of Koka, Agda, Ruby and TypeScript use. Nix fetches the package by
 * hash and links it where the build resolves it (modules/languages/koka.nix),
 * so it is not an npm dependency of this repository and its own typings are
 * not here.
 */
declare module "@bjorn3/browser_wasi_shim" {
  /** WASI's answer about an open file, and about a file; the second writes itself to the memory. */
  interface Fdstat {
    fs_filetype: number;
    fs_rights_base: bigint;
    fs_rights_inherited: bigint;
  }
  interface Filestat {
    write_bytes(view: DataView, at: number): void;
  }

  export abstract class Fd {}
  export abstract class Inode {}

  export class File extends Inode {
    data: Uint8Array;
    constructor(data: ArrayBuffer | Uint8Array | number[]);
    stat(): Filestat;
  }

  export class Directory extends Inode {
    contents: Map<string, Inode>;
    constructor(contents: Map<string, Inode> | [string, Inode][]);
    stat(): Filestat;
    create_entry_for_path(path: string, directory: boolean): { ret: number; entry: Inode | null };
  }

  export class OpenFile extends Fd {
    file: File;
    constructor(file: File);
    fd_fdstat_get(): { ret: number; fdstat: Fdstat };
    fd_read(size: number): { ret: number; data: Uint8Array };
    fd_write(data: Uint8Array): { ret: number; nwritten: number };
    fd_pwrite(data: Uint8Array, offset: bigint): { ret: number; nwritten: number };
    fd_filestat_set_size(size: bigint): number;
  }

  export class OpenDirectory extends Fd {
    fd_fdstat_get(): { ret: number; fdstat: Fdstat };
    path_lookup(path: string, flags: number): { ret: number; inode_obj: Inode | null };
    path_open(
      dirflags: number,
      path: string,
      oflags: number,
      rights: bigint,
      inheriting: bigint,
      flags: number,
    ): { ret: number; fd_obj: Fd | null };
    path_create_directory(path: string): number;
    path_filestat_set_times(
      flags: number,
      path: string,
      atim: bigint,
      mtim: bigint,
      set: number,
    ): number;
  }

  export class PreopenDirectory extends OpenDirectory {
    constructor(name: string, contents: Map<string, Inode>);
  }

  export class ConsoleStdout extends Fd {
    constructor(write: (buffer: Uint8Array) => void);
    fd_fdstat_get(): { ret: number; fdstat: Fdstat };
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
