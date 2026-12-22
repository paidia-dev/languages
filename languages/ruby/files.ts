/**
 * What Ruby's `File`, `Dir` and `FileUtils` ask of a file system and the in-memory WASI leaves out:
 *
 *   rights   without them no file or directory seems writable, `/tmp` included
 *   times    when a file was made, written or touched; the shim says 1970
 *   EEXIST   from `mkdir` of a directory that is there
 *
 * Importing this module adds them to the shim's classes, a method each. Still missing: symbolic
 * links, modes, and a directory's time when its entries change.
 */
import { Directory, File, type Inode, OpenDirectory, OpenFile } from "@bjorn3/browser_wasi_shim";

/** WASI's rights, all thirty, and its numbers for `path_open` and `path_filestat_set_times`. */
const RIGHTS = (1n << 30n) - 1n;
const CREATE_NEW_DIRECTORY = 1 | 2 | 4;
const SET_TIME = 4;
const SET_TIME_NOW = 8;

const changed = new WeakMap<Inode, bigint>();
const now = () => BigInt(Date.now()) * 1_000_000n;

/** Notes that a file or directory changed now, or at a time in nanoseconds. */
export function touch<T extends Inode>(inode: T, time = now()): T {
  changed.set(inode, time);
  return inode;
}

/** Calls `then` after a method of a class, with the object and what the method answered. */
function after<K extends string, T extends Record<K, (...args: never[]) => unknown>>(
  prototype: T,
  name: K,
  then: (it: T, answer: ReturnType<T[K]>) => void,
): void {
  const method = prototype[name] as unknown as (...args: unknown[]) => ReturnType<T[K]>;
  prototype[name] = function (this: T, ...args: unknown[]) {
    const answer = method.apply(this, args);
    then(this, answer);
    return answer;
  } as unknown as T[K];
}

for (const { prototype } of [OpenFile, OpenDirectory])
  after(prototype, "fd_fdstat_get", (_, { fdstat }) => {
    fdstat.fs_rights_base = RIGHTS;
    fdstat.fs_rights_inherited = RIGHTS;
  });

for (const { prototype } of [File, Directory])
  after(prototype, "stat", (inode, stat) => {
    const write = stat.write_bytes.bind(stat);
    // The shim writes its three times, zeros, some bytes before their places.
    stat.write_bytes = (view, at) => {
      write(view, at);
      for (const place of [40, 48, 56])
        view.setBigUint64(at + place, changed.get(inode) ?? 0n, true);
    };
  });
after(Directory.prototype, "create_entry_for_path", (_, { entry }) => {
  if (entry !== null) touch(entry);
});
for (const write of ["fd_write", "fd_pwrite", "fd_filestat_set_size"] as const)
  after(OpenFile.prototype, write, ({ file }) => touch(file));

OpenDirectory.prototype.path_filestat_set_times = function (flags, path, _atime, mtime, set) {
  const { ret, inode_obj } = this.path_lookup(path, flags);
  if (inode_obj === null) return ret;
  if (set & (SET_TIME | SET_TIME_NOW)) touch(inode_obj, set & SET_TIME ? mtime : now());
  return 0;
};

OpenDirectory.prototype.path_create_directory = function (path) {
  return this.path_open(0, path, CREATE_NEW_DIRECTORY, 0n, 0n, 0).ret;
};
