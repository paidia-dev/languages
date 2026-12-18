import { describe, expect, test } from "vitest";
import { format, inspect } from "./inspect.ts";

describe("inspect", () => {
  test("primitives", () => {
    expect(inspect("it's")).toBe('"it\'s"');
    expect(inspect("a\nb")).toBe("'a\\nb'");
    expect([1, -0, 1n, true, undefined, null, Symbol("s")].map(inspect)).toEqual([
      "1",
      "-0",
      "1n",
      "true",
      "undefined",
      "null",
      "Symbol(s)",
    ]);
  });

  test("objects and arrays, as Node prints them", () => {
    expect(inspect({ a: 1, "b-c": "x", d: [1, 2] })).toBe("{ a: 1, 'b-c': 'x', d: [ 1, 2 ] }");
    expect(inspect([])).toBe("[]");
    expect(inspect({})).toBe("{}");
    const holes = [1, 2, 3];
    delete holes[1];
    expect(inspect(holes)).toBe("[ 1, <1 empty item>, 3 ]");
    expect(inspect(Object.create(null))).toBe("[Object: null prototype] {}");
  });

  test("classes, functions, Map and Set", () => {
    class Point {
      x = 1;
    }
    expect(inspect(new Point())).toBe("Point { x: 1 }");
    expect(inspect(Point)).toBe("[class Point]");
    expect(inspect(function named() {})).toBe("[Function: named]");
    expect(inspect(() => {})).toBe("[Function (anonymous)]");
    expect(inspect(new Map([["a", 1]]))).toBe("Map(1) { 'a' => 1 }");
    expect(inspect(new Set([1, 2]))).toBe("Set(2) { 1, 2 }");
    expect(inspect(new Uint8Array([1, 2]))).toBe("Uint8Array(2) [ 1, 2 ]");
  });

  test("errors print as name and message", () => {
    expect(inspect(new RangeError("too far"))).toBe("RangeError: too far");
    expect(inspect({ e: new Error("x") })).toBe("{ e: [Error: x] }");
  });

  test("depth, cycles and long output", () => {
    expect(inspect({ a: { b: { c: { d: 1 } } } })).toBe("{ a: { b: { c: [Object] } } }");
    const cycle: Record<string, unknown> = {};
    cycle["self"] = cycle;
    expect(inspect(cycle)).toBe("{ self: [Circular] }");
    const long = inspect({ first: "x".repeat(30), second: "y".repeat(30), third: 3 });
    expect(long.split("\n")).toHaveLength(5);
    expect(inspect(Array.from({ length: 101 }, (_, i) => i)).endsWith("... 1 more item\n]")).toBe(
      true,
    );
  });
});

describe("format", () => {
  test("strings print as they are, the rest inspected, joined by spaces", () => {
    expect(format(["a", 1, { b: "c" }, ["d"]])).toBe("a 1 { b: 'c' } [ 'd' ]");
    expect(format([])).toBe("");
  });

  test("directives", () => {
    expect(format(["%s is %d, %i, %f %j %%", "x", 42, "7.9", "1.5", { a: 1 }])).toBe(
      'x is 42, 7, 1.5 {"a":1} %',
    );
    expect(format(["%o", { a: 1 }])).toBe("{ a: 1 }");
    expect(format(["%s", "a", "b", 3])).toBe("a b 3");
    expect(format(["%s %s", "only"])).toBe("only %s");
    expect(format(["100%", 5])).toBe("100% 5");
  });
});
