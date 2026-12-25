import { inspect as nodes } from "node:util";
import { describe, expect, test } from "vitest";
import { format, inspect } from "./inspect.ts";

describe("inspect", () => {
  test("primitives", () => {
    expect(inspect("it's")).toBe('"it\'s"');
    expect(inspect("a\nb")).toBe("'a\\nb'");
    expect([1, -0, 1n, true, undefined, null, Symbol("s")].map((value) => inspect(value))).toEqual([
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

  class NotFound extends Error {}
  class ValidationError extends Error {}
  class Named extends Error {
    override name = "CustomError";
  }
  const cause = (message: string, cause: unknown) => new Error(message, { cause });
  const assigned = Object.assign(new Error("assigned"), { cause: "why", stack: "" });
  test.each<[string, () => Error]>([
    ["a name and a message", () => new RangeError("too far")],
    ["no message", () => new Error()],
    ["a class that has no name of its own", () => new NotFound("gone")],
    ["a class whose name holds its parent's", () => new ValidationError("bad")],
    ["a class that sets the name", () => new Named("n")],
    ["one of the browser's", () => new DOMException("no", "NotSupportedError")],
    ["properties", () => Object.assign(new Error("x"), { code: "E1", [Symbol("s")]: [1] })],
    [
      "long properties",
      () => Object.assign(new Error("x"), { a: "y".repeat(40), b: "z".repeat(40) }),
    ],
    ["a cause", () => cause("outer", cause("mid", new TypeError("in")))],
    ["a cause that is no error", () => cause("outer", null)],
    ["a cause that was assigned", () => assigned],
    ["several errors", () => new AggregateError([new Error("a"), new TypeError("b")], "all")],
  ])("an error as Node.js prints one without a stack: %s", (_, make) => {
    const error = make();
    const flat = (one: unknown) => {
      if (!(one instanceof Error)) return;
      const value = one.message === "" ? one.name : `${one.name}: ${one.message}`;
      Object.defineProperty(one, "stack", { value, enumerable: false });
      flat(one.cause);
      if (one instanceof AggregateError) one.errors.forEach(flat);
    };
    flat(error);
    expect(inspect([error])).toBe(nodes([error]));
    // The whole argument is not in brackets.
    expect(inspect(error)).toBe(nodes(error).replace(/^\[(.*?)\](?= \{|$)/, "$1"));
  });

  test("a long chain of causes keeps its messages, one in a circle ends", () => {
    const chain = cause("0", cause("1", cause("2", cause("3", cause("4", null)))));
    expect(inspect(chain)).toContain("[cause]: [Error: 3]");
    const circle = new Error("round");
    circle.cause = circle;
    expect(inspect(circle)).toBe("Error: round { cause: [Circular] }");
  });

  test("with their calls, errors break their lines as Node.js does", () => {
    const error = Object.assign(cause("outer", new Error("inner")), { code: 1 });
    expect(inspect(error, (e) => [`at ${e.message} (main.js:1:2)`])).toBe(
      [
        "Error: outer",
        "    at outer (main.js:1:2) {",
        "  code: 1,",
        "  [cause]: Error: inner",
        "      at inner (main.js:1:2)",
        "}",
      ].join("\n"),
    );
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
