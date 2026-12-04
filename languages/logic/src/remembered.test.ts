import { describe, expect, it } from "vitest";
import { remembered } from "./remembered.ts";

describe("remembered", () => {
  it("computes once per key, and again when the key changes", () => {
    let calls = 0;
    const square = remembered(
      (n: number) => String(n),
      (n: number) => {
        calls++;
        return n * n;
      },
    );
    expect([square(3), square(3), square(4), square(3)]).toEqual([9, 9, 16, 9]);
    expect(calls).toBe(3);
  });

  it("keeps nothing when the computation throws", () => {
    let calls = 0;
    const failing = remembered(
      () => "k",
      () => {
        calls++;
        throw new Error("no");
      },
    );
    expect(() => failing()).toThrow("no");
    expect(() => failing()).toThrow("no");
    expect(calls).toBe(2);
  });
});
