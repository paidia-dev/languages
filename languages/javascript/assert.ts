/**
 * `node:assert` for the page's tests of a JavaScript or TypeScript program (./check.ts): the functions
 * of Node.js's module that tests of an exercise use, with their arguments and their notion of equal.
 * No browser has them. A failure holds what the test's author says of it, what was expected and what
 * came; its message is all of it.
 */
import { type Why, words } from "../checks.ts";
import { inspect } from "./inspect.ts";

export class AssertionError extends Error {
  override name = "AssertionError";
  readonly code = "ERR_ASSERTION";
  /** What a verdict says of it. */
  readonly why: Why;

  constructor(why: Why) {
    super(words(why));
    this.why = why;
  }
}

type Message = string | Error | undefined;

function fail(message: Message, said: Why): never {
  // As in Node.js: an error given as the message is what the assertion throws.
  if (message instanceof Error) throw message;
  throw new AssertionError(message === undefined ? said : { message, ...said });
}

const typeOf = (value: object) => Object.prototype.toString.call(value);

/** Whether two values are deeply equal: `strict` as `deepStrictEqual`, else as `deepEqual`. */
export function alike(a: unknown, b: unknown, strict: boolean): boolean {
  // The pairs that are being compared: two values with the same cycles are equal.
  const pairs = new Map<object, object>();
  const same = (x: unknown, y: unknown): boolean => {
    if (Object.is(x, y)) return true;
    if (typeof x !== "object" || typeof y !== "object" || x === null || y === null)
      // biome-ignore lint/suspicious/noDoubleEquals: `deepEqual` compares primitive values so.
      return !strict && x == y;
    if (typeOf(x) !== typeOf(y)) return false;
    if (strict && Object.getPrototypeOf(x) !== Object.getPrototypeOf(y)) return false;
    if (pairs.get(x) === y) return true;
    pairs.set(x, y);
    const equal = contents(x, y) && properties(x, y);
    pairs.delete(x);
    return equal;
  };
  /** What an object holds besides its properties. */
  const contents = (x: object, y: object): boolean => {
    if (Array.isArray(x)) return x.length === (y as unknown[]).length;
    if (x instanceof Error)
      return x.name === (y as Error).name && x.message === (y as Error).message;
    if (x instanceof RegExp) return String(x) === String(y);
    if (x instanceof Map && y instanceof Map)
      return (
        x.size === y.size &&
        [...x].every(([key, value]) =>
          y.has(key)
            ? same(value, y.get(key))
            : typeof key === "object" && [...y].some(([k, v]) => same(key, k) && same(value, v)),
        )
      );
    if (x instanceof Set && y instanceof Set)
      return (
        x.size === y.size &&
        [...x].every(
          (value) =>
            y.has(value) || (typeof value === "object" && [...y].some((v) => same(value, v))),
        )
      );
    if (x instanceof ArrayBuffer && y instanceof ArrayBuffer)
      return same(new Uint8Array(x), new Uint8Array(y));
    // A date, and the objects of a number, a string and the like.
    if (x instanceof Date || /^\[object (Number|String|Boolean|BigInt|Symbol)\]$/.test(typeOf(x)))
      return Object.is(x.valueOf(), y.valueOf());
    // Nothing tells two of these apart from outside.
    return !(x instanceof Promise || x instanceof WeakMap || x instanceof WeakSet);
  };
  const properties = (x: object, y: object): boolean => {
    const keys = (o: object) => [
      ...Object.keys(o),
      ...(strict
        ? Object.getOwnPropertySymbols(o).filter((s) =>
            Object.prototype.propertyIsEnumerable.call(o, s),
          )
        : []),
    ];
    const own = keys(x);
    return (
      own.length === keys(y).length &&
      own.every(
        (key) =>
          Object.hasOwn(y, key) &&
          same((x as Record<PropertyKey, unknown>)[key], (y as Record<PropertyKey, unknown>)[key]),
      )
    );
  };
  return same(a, b);
}

/** Whether `error` is what `throws` was told to expect; nothing told takes any error. */
function expectedError(error: unknown, expected: unknown): boolean {
  if (expected === undefined) return true;
  if (expected instanceof RegExp) return expected.test(String(error));
  if (typeof expected === "function") {
    const { prototype } = expected as { prototype?: object };
    if (prototype !== undefined && error instanceof (expected as never)) return true;
    // A class it is not of. Another function judges the error itself.
    if (prototype instanceof Error || expected === Error) return false;
    return (expected as (error: unknown) => unknown)(error) === true;
  }
  const found = (error ?? {}) as Record<string, unknown>;
  return Object.entries(expected as object).every(([key, value]) =>
    value instanceof RegExp && typeof found[key] === "string"
      ? value.test(found[key])
      : alike(found[key], value, true),
  );
}

type Expected = unknown;

/** `throws(f, expected?, message?)`, where a text in the second place is the message. */
const told = (expected: Expected, message: Message): [Expected, Message] =>
  typeof expected === "string" ? [undefined, expected] : [expected, message];

function judge(threw: boolean, error: unknown, given: Expected, note: Message, what: string) {
  const [expected, message] = told(given, note);
  if (!threw) fail(message, { expected: what, got: "none" });
  if (!expectedError(error, expected))
    fail(message, { expected: inspect(expected), got: inspect(error) });
}

function make(strict: boolean) {
  const truthy = (value: unknown, message?: Message) => {
    if (!value) fail(message, { expected: "a true value", got: inspect(value) });
  };
  // biome-ignore lint/suspicious/noDoubleEquals: `equal` of `node:assert` compares so.
  const equals = (a: unknown, b: unknown) => Object.is(a, b) || (!strict && a == b);
  const comparison =
    (holds: (a: unknown, b: unknown) => boolean, not = "") =>
    (actual: unknown, expected: unknown, message?: Message) => {
      if (holds(actual, expected)) return;
      fail(message, { expected: `${not}${inspect(expected)}`, got: inspect(actual) });
    };
  const not = (holds: (a: unknown, b: unknown) => boolean) =>
    comparison((a, b) => !holds(a, b), "anything but ");
  const deep = (a: unknown, b: unknown) => alike(a, b, strict);
  const deepStrict = (a: unknown, b: unknown) => alike(a, b, true);
  return Object.assign(truthy.bind(null), {
    AssertionError,
    ok: truthy,
    equal: comparison(equals),
    notEqual: not(equals),
    strictEqual: comparison(Object.is),
    notStrictEqual: not(Object.is),
    deepEqual: comparison(deep),
    notDeepEqual: not(deep),
    deepStrictEqual: comparison(deepStrict),
    notDeepStrictEqual: not(deepStrict),
    match: (text: string, pattern: RegExp, message?: Message) => {
      if (typeof text !== "string" || !pattern.test(text))
        fail(message, { expected: `a text that matches ${pattern}`, got: inspect(text) });
    },
    doesNotMatch: (text: string, pattern: RegExp, message?: Message) => {
      if (typeof text === "string" && pattern.test(text))
        fail(message, { expected: `a text that does not match ${pattern}`, got: inspect(text) });
    },
    throws: (run: () => unknown, expected?: Expected, message?: Message) => {
      let threw = false;
      let error: unknown;
      try {
        run();
      } catch (thrown) {
        threw = true;
        error = thrown;
      }
      judge(threw, error, expected, message, "an exception");
    },
    rejects: async (run: Promise<unknown> | (() => Promise<unknown>), ...rest: unknown[]) => {
      let threw = false;
      let error: unknown;
      try {
        await (typeof run === "function" ? run() : run);
      } catch (thrown) {
        threw = true;
        error = thrown;
      }
      judge(threw, error, rest[0], rest[1] as Message, "a rejection");
    },
    fail: (message: string | Error = "Failed") => {
      throw message instanceof Error ? message : new AssertionError({ message });
    },
  });
}

/** `node:assert`, and `node:assert/strict`, where `equal` and `deepEqual` are the strict ones. */
export const strict = make(true);
export const assert = Object.assign(make(false), { strict });
Object.assign(strict, { strict });
