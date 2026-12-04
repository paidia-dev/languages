import { describe, expect, it } from "vitest";
import { byteString, type PackEntry, pack, split, unpack } from "./pack.ts";

const entry = (name: string, ...bytes: number[]): PackEntry => ({
  name,
  data: new Uint8Array(bytes),
});

describe("pack", () => {
  it("round-trips entries, including an empty file and a non-ASCII name", () => {
    const entries = [entry("stdlib.cmi", 0, 255, 128), entry("empty.cmi"), entry("é.cmt", 7)];
    expect(unpack(pack(entries))).toEqual(entries);
  });

  it("reads an entry of 70 000 bytes (past a 16-bit length)", () => {
    const data = new Uint8Array(70_000).fill(9);
    expect(unpack(pack([{ name: "big.cmi", data }]))[0]?.data).toEqual(data);
  });

  it("refuses a truncated pack", () => {
    const bytes = pack([entry("a.cmi", 1, 2, 3)]);
    expect(() => unpack(bytes.subarray(0, bytes.length - 1))).toThrow(/ends inside/);
    expect(() => unpack(bytes.subarray(0, 3))).toThrow(/ends inside/);
  });
});

describe("split", () => {
  it("starts a new pack when the next entry would pass the limit", () => {
    // Each of a and b takes 6 + 1 + 3 = 10 bytes.
    const groups = split([entry("a", 1, 2, 3), entry("b", 1, 2, 3), entry("c", 1)], 20);
    expect(groups.map((g) => g.map((e) => e.name))).toEqual([["a", "b"], ["c"]]);
    for (const g of groups) expect(pack(g).length).toBeLessThanOrEqual(20);
  });

  it("gives an entry larger than the limit a pack of its own", () => {
    const groups = split([entry("a", 1), entry("big", 1, 2, 3, 4, 5, 6, 7, 8), entry("c", 1)], 10);
    expect(groups.map((g) => g.map((e) => e.name))).toEqual([["a"], ["big"], ["c"]]);
  });
});

describe("byteString", () => {
  it("has one character per byte, over any length", () => {
    const bytes = Uint8Array.from({ length: 20_000 }, (_, i) => i % 256);
    const text = byteString(bytes);
    expect(text.length).toBe(20_000);
    expect(Uint8Array.from(text, (c) => c.charCodeAt(0))).toEqual(bytes);
  });
});
