import { describe, expect, it } from "vitest";
import { Files, Wasi } from "./wasi.ts";

/** A module's memory, and the calls it makes of `wasi`. */
function connected(files: Files) {
  const wasi = new Wasi({ files, args: [], write: () => {} });
  const memory = new WebAssembly.Memory({ initial: 1 });
  wasi.attach({ exports: { memory } } as unknown as WebAssembly.Instance);
  const view = new DataView(memory.buffer);
  const call = (name: string, ...args: (number | bigint)[]) =>
    (wasi.imports[name] as (...args: (number | bigint)[]) => number)(...args);
  /** Writes a path at 0; gives where it is and its length. */
  const path = (text: string) => {
    new Uint8Array(memory.buffer).set(new TextEncoder().encode(text));
    return [0, text.length] as const;
  };
  /** The times a file was read and changed, as `stat` gives them. */
  const times = (name: string) => {
    expect(call("path_filestat_get", 3, 0, ...path(name), 256)).toBe(0);
    return [view.getBigUint64(256 + 40, true), view.getBigUint64(256 + 48, true)];
  };
  return { call, path, times };
}

describe("Wasi", () => {
  it("gives a file the time it was made at, and keeps the times a program sets", () => {
    let now = 5n;
    const files = new Files(1 << 20, () => now);
    files.write("notes", new Uint8Array([1]));
    const { call, path, times } = connected(files);
    expect(times("notes")).toEqual([5n, 5n]);
    now = 9n;
    // The bits: the first number, now, the second number, now.
    expect(call("path_filestat_set_times", 3, 0, ...path("notes"), 7n, 0n, 1 | 8)).toBe(0);
    expect(times("notes")).toEqual([7n, 9n]);
    expect(call("path_filestat_set_times", 3, 0, ...path("notes"), 0n, 2n, 4)).toBe(0);
    expect(times("notes")).toEqual([7n, 2n]);
  });

  it("gives every file one time without a clock, which clang's precompiled files need", () => {
    const files = new Files();
    files.write("a", new Uint8Array());
    expect(connected(files).times("a")).toEqual([0n, 0n]);
  });
});
