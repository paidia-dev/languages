/**
 * Changes SOSML in place, once, before its first use: `sosml.js` is loaded as it was
 * released. SOSML exports its classes, so each change replaces a method.
 *
 *  - reals follow the Basis library: division by zero gives `inf` or `nan`, a
 *    comparison with `nan` is false, and a real prints as `1E22`, `~inf`, `0.5`;
 *  - a word has 31 bits and wraps, and prints as `0wx1F`;
 *  - a recursion deeper than MAX_STACK ends as a stack overflow. SOSML keeps its
 *    own stack on the heap, where a runaway recursion would take gigabytes;
 *  - the parser notes which tokens an expression came from, and an error or a
 *    warning the innermost expression it was found in (`placeOf`).
 */
import type { Counter, Interpreter, NumberValue, State, Warning } from "./sosml.ts";

/**
 * The entries SOSML's stack may have when a function is called. `1 + f (n - 1)` takes two a
 * level, so 100,000 levels, in about 900 MB and a second.
 */
const MAX_STACK = 200_000;

/** The recursion went past MAX_STACK. */
export class StackOverflow extends Error {
  readonly warnings: Warning[];
  constructor(warnings: Warning[]) {
    super("stack overflow");
    this.warnings = warnings;
  }
}

/** The digits of a real as SML prints them: `~` for the sign, `E` for the exponent. */
export function sml(text: string): string {
  return text.replaceAll("-", "~").replace(/e\+?/, "E");
}

/** `Real.toString`: up to `digits` significant digits, an exponent for the very large and small. */
export function realText(value: number, digits = 12): string {
  if (Number.isNaN(value)) return "nan";
  if (!Number.isFinite(value)) return value > 0 ? "inf" : "~inf";
  if (value === 0) return Object.is(value, -0) ? "~0.0" : "0.0";
  const [mantissa = "", exponent = "0"] = value.toExponential(digits - 1).split("e");
  const short = mantissa.includes(".") ? mantissa.replace(/\.?0+$/, "") : mantissa;
  if (Number(exponent) < -4 || Number(exponent) >= digits)
    return sml(Number(exponent) === 0 ? short : `${short}e${Number(exponent)}`);
  const text = value.toFixed(Math.max(0, digits - 1 - Number(exponent)));
  const plain = text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, ".0") : `${text}.0`;
  return sml(plain);
}

/** The first token of an expression, and the one after its last. */
export type Place = [from: number, to: number];

const places = new WeakMap<object, Place>();

/** Where an error or a warning of SOSML was found, as tokens of the text that was interpreted. */
export function placeOf(message: unknown): Place | undefined {
  return typeof message === "object" && message !== null ? places.get(message) : undefined;
}

type Method = (this: object, ...args: unknown[]) => unknown;
const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

/** Replaces the method `name` that `prototype` itself has, if it has one. */
function wrap(prototype: object, name: string, around: (method: Method) => Method): void {
  const method = Object.getOwnPropertyDescriptor(prototype, name)?.value as unknown;
  if (typeof method === "function")
    Object.defineProperty(prototype, name, {
      value: around(method as Method),
      writable: true,
      configurable: true,
    });
}

const seen = new WeakSet<object>();

/** Makes the class of `node` keep its place when it is simplified, and give it to what it finds. */
function keepPlaces(node: object): void {
  const prototype = Object.getPrototypeOf(node) as object | null;
  if (!prototype || prototype === Object.prototype || seen.has(prototype)) return;
  seen.add(prototype);
  wrap(
    prototype,
    "simplify",
    (method) =>
      function (...args) {
        const simple = method.apply(this, args);
        const place = places.get(this);
        if (isObject(simple)) {
          keepPlaces(simple);
          if (place && !places.has(simple)) places.set(simple, place);
        }
        return simple;
      },
  );
  for (const name of ["getType", "matchType", "elaborate"])
    wrap(
      prototype,
      name,
      (method) =>
        function (...args) {
          const place = places.get(this);
          if (!place) return method.apply(this, args);
          try {
            const result = method.apply(this, args);
            // The second part of what they return is the warnings found inside.
            const warnings: unknown = Array.isArray(result) ? result[1] : undefined;
            if (Array.isArray(warnings))
              for (const warning of warnings)
                if (isObject(warning) && !places.has(warning)) places.set(warning, place);
            return result;
          } catch (error) {
            if (isObject(error) && !places.has(error)) places.set(error, place);
            throw error;
          }
        },
    );
}

const mended = new WeakSet<Interpreter>();

export function mend(I: Interpreter): void {
  if (mended.has(I)) return;
  mended.add(I);

  const real = I.Values.Real.prototype as NumberValue;
  real.pcToString = function (_state, counter) {
    const text = realText(this.value);
    counter.charactersLeft -= text.length;
    return text;
  };
  real.compareTo = function (other) {
    if (this.value < other.value) return -1;
    if (this.value > other.value) return 1;
    return this.value === other.value ? 0 : Number.NaN;
  };

  const { Word } = I.Values;
  const word = (value: number) => new Word(value & 0x7fffffff);
  Object.assign(Word.prototype, {
    pcToString(this: { value: number }, _state: State | undefined, counter: Counter) {
      const text = `0wx${this.value.toString(16).toUpperCase()}`;
      counter.charactersLeft -= text.length;
      return text;
    },
    negate(this: { value: number }) {
      return word(-this.value);
    },
    add(this: { value: number }, other: { value: number }) {
      return word(this.value + other.value);
    },
    multiply(this: { value: number }, other: { value: number }) {
      return word(Math.imul(this.value, other.value));
    },
    hasOverflow: () => false,
  });

  const closure = I.Values.FunctionValue.prototype;
  const call = closure.compute;
  closure.compute = function (stack, argument, state) {
    if (stack.length > MAX_STACK) throw new StackOverflow(state.getWarnings());
    call.call(this, stack, argument, state);
  };

  const parser = I.Parser.Parser.prototype;
  for (const name of Object.getOwnPropertyNames(parser)) {
    // A type has no place of its own: its errors name it.
    if (!name.startsWith("parse") || name.includes("Type")) continue;
    wrap(
      parser,
      name,
      (method) =>
        function (...args) {
          const from = (this as { position: number }).position;
          const node = method.apply(this, args);
          if (isObject(node) && !Array.isArray(node)) {
            keepPlaces(node);
            if (!places.has(node))
              places.set(node, [from, (this as { position: number }).position]);
          }
          return node;
        },
    );
  }
}
