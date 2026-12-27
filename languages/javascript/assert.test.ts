import nodeAssert from "node:assert";
import nodeStrict from "node:assert/strict";
import { expect, test } from "vitest";
import { assert, strict } from "./assert.ts";

const holds = (check: () => unknown): boolean => {
  try {
    check();
    return true;
  } catch {
    return false;
  }
};

class Point {
  x = 1;
}
const cycle = (name: string) => {
  const made: Record<string, unknown> = { name };
  made["self"] = made;
  return made;
};
const VALUES: [unknown, unknown][] = [
  [1, 1],
  [1, "1"],
  [0, -0],
  [Number.NaN, Number.NaN],
  [null, undefined],
  [
    [1, [2]],
    [1, [2]],
  ],
  [[1, 2], [1]],
  [[1, undefined], [1]],
  [
    { a: 1, b: 2 },
    { b: 2, a: 1 },
  ],
  [{ a: 1 }, { a: 1, b: undefined }],
  [{ a: "1" }, { a: 1 }],
  [{ x: 1 }, new Point()],
  [new Map([["a", [1]]]), new Map([["a", [1]]])],
  [new Map([[{ k: 1 }, 1]]), new Map([[{ k: 1 }, 1]])],
  [new Map([["a", 1]]), new Map([["a", 2]])],
  [new Set([1, { a: 1 }]), new Set([{ a: 1 }, 1])],
  [new Set([1]), new Set([2])],
  [new Date(1), new Date(1)],
  [new Date(1), new Date(2)],
  [/a/g, /a/i],
  [new Error("a"), new Error("a")],
  [new Error("a"), new TypeError("a")],
  [new Uint8Array([1]), new Uint8Array([1])],
  [new Uint8Array([1]), new Uint8Array([2])],
  [Object(1), Object(2)],
  [[], {}],
  [cycle("a"), cycle("a")],
  [cycle("a"), cycle("b")],
];

test("two values are equal where Node.js's assert says so", () => {
  const names = ["equal", "strictEqual", "deepEqual", "deepStrictEqual"] as const;
  const not = ["notEqual", "notStrictEqual", "notDeepEqual", "notDeepStrictEqual"] as const;
  type Compares = Record<(typeof names | typeof not)[number], (a: unknown, b: unknown) => void>;
  const pairs: [ours: Compares, nodes: Compares][] = [
    [assert, nodeAssert],
    [strict, nodeStrict],
  ];
  for (const [ours, nodes] of pairs)
    for (const name of [...names, ...not])
      for (const [i, [a, b]] of VALUES.entries())
        expect([name, i, holds(() => ours[name](a, b))]).toEqual([
          name,
          i,
          holds(() => nodes[name](a, b)),
        ]);
});

test("throws takes what Node.js's takes", async () => {
  const thrower = () => {
    throw new RangeError("too far");
  };
  const expected: [ran: () => unknown, ...expected: unknown[]][] = [
    [() => 1],
    [thrower],
    [thrower, RangeError],
    [thrower, Error],
    [thrower, TypeError],
    [thrower, /far/],
    [thrower, /near/],
    [thrower, { message: "too far" }],
    [thrower, { name: "RangeError", message: /too/ }],
    [thrower, { message: "too near" }],
    [thrower, (error: Error) => error.message.length === 7],
    [thrower, () => false],
  ];
  for (const [i, [run, ...rest]] of expected.entries()) {
    const nodes = holds(() => nodeStrict.throws(run, ...(rest as [])));
    expect([i, holds(() => strict.throws(run, ...rest))]).toEqual([i, nodes]);
    const rejected = await strict
      .rejects(async () => run(), ...rest)
      .then(
        () => true,
        () => false,
      );
    expect([i, rejected]).toEqual([i, nodes]);
  }
});

test("a failure says what was expected and what came", () => {
  const said = (check: () => unknown) => {
    try {
      check();
    } catch (error) {
      return String(error);
    }
    return "";
  };
  expect(said(() => assert.equal(5, 6))).toBe("AssertionError: expected 6, got 5");
  expect(said(() => assert.deepEqual([1], [1, 2], "all of them"))).toBe(
    "AssertionError: all of them\nexpected [ 1, 2 ], got [ 1 ]",
  );
  expect(said(() => assert(0))).toBe("AssertionError: expected a true value, got 0");
  expect(said(() => assert.throws(() => 1))).toBe(
    "AssertionError: expected an exception, got none",
  );
  expect(said(() => assert.ok(false, new TypeError("mine")))).toBe("TypeError: mine");
});
