import { afterEach, describe, expect, it, vi } from "vitest";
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
  /** What a clock shows. */
  const clock = (id: number) => {
    expect(call("clock_time_get", id, 0n, 256)).toBe(0);
    return view.getBigUint64(256, true);
  };
  return { call, path, times, clock };
}

afterEach(() => vi.restoreAllMocks());

describe("Wasi", () => {
  it("has a time of day that goes on between two milliseconds of `Date.now`", () => {
    vi.spyOn(Date, "now").mockReturnValue(1000);
    const now = vi.spyOn(performance, "now").mockReturnValue(5.25);
    const { clock } = connected(new Files());
    expect([clock(0), clock(1)]).toEqual([1_000_000_000n, 5_250_000n]);
    now.mockReturnValue(5.75);
    expect([clock(0), clock(1)]).toEqual([1_000_500_000n, 5_750_000n]);
  });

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

describe("a host of a program that has no root", () => {
  it("names its directories, and ends the program where it asks for that", () => {
    const files = new Files();
    files.write("work/a", new Uint8Array([1, 2]));
    files.write("lib/b", new Uint8Array());
    const wasi = new Wasi({
      files,
      args: [],
      write: () => {},
      preopens: [
        [".", "work"],
        ["/lib", "lib"],
      ],
      throwsAtExit: true,
    });
    const memory = new WebAssembly.Memory({ initial: 1 });
    wasi.attach({ exports: { memory } } as unknown as WebAssembly.Instance);
    const call = (name: string, ...args: (number | bigint)[]) =>
      (wasi.imports[name] as (...args: (number | bigint)[]) => number)(...args);
    const name = (fd: number) => {
      expect(call("fd_prestat_get", fd, 0)).toBe(0);
      const length = new DataView(memory.buffer).getUint32(4, true);
      expect(call("fd_prestat_dir_name", fd, 16, length)).toBe(0);
      return new TextDecoder().decode(new Uint8Array(memory.buffer, 16, length));
    };
    expect([name(3), name(4)]).toEqual([".", "/lib"]);
    expect(call("fd_prestat_get", 5, 0)).not.toBe(0);
    new Uint8Array(memory.buffer).set(new TextEncoder().encode("a"), 32);
    expect(call("path_filestat_get", 3, 0, 32, 1, 256)).toBe(0);
    expect(new DataView(memory.buffer).getBigUint64(256 + 32, true)).toBe(2n);
    expect(call("fd_pread", 0, 0, 0, 0n, 256)).toBe(70);
    expect(() => call("proc_exit", 3)).toThrow("ended");
  });
});
