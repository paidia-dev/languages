/**
 * WebAssembly's values between JavaScript and the reader: a result as text, an
 * argument from text, and an engine's error in the standard's words.
 */
import type { Signature } from "./compiler.ts";

/** The shortest decimal that names this `f32`: JavaScript would print its digits as an `f64`. */
function float32(value: number): string {
  for (let digits = 1; digits < 9; digits++) {
    const short = Number(value.toPrecision(digits));
    if (Math.fround(short) === value) return String(short);
  }
  return String(value);
}

/** A value of the type `type` as text. */
export function show(value: unknown, type: string): string {
  if (typeof value === "number") {
    if (Object.is(value, -0)) return "-0";
    return type === "f32" && Number.isFinite(value) ? float32(value) : String(value);
  }
  if (typeof value === "bigint" || typeof value === "string") return String(value);
  if (value === null || value === undefined) return "null";
  if (typeof value === "function") return "a function";
  // A struct or an array of the module: the host can hold it and not look inside.
  return `a reference of type ${type}`;
}

/** The results of a call: one, or several as `(1, 2)`. */
export function showResults(result: unknown, types: string[]): string {
  if (types.length <= 1) return show(result, types[0] ?? "");
  const values = [...(result as Iterable<unknown>)];
  return `(${values.map((v, i) => show(v, types[i] ?? "")).join(", ")})`;
}

const INTEGER = /^[+-]?(0x[0-9a-f]+(_[0-9a-f]+)*|\d+(_\d+)*)$/i;

/** The argument `text` as a value of `type`, or an error that says what is wrong. */
export function parseArgument(text: string, type: string): unknown {
  if (type === "i32" || type === "i64") {
    if (!INTEGER.test(text)) throw new Error(`"${text}" is not an ${type}`);
    const magnitude = BigInt(text.replace(/^[+-]/, "").replaceAll("_", ""));
    const value = text.startsWith("-") ? -magnitude : magnitude;
    const bits = type === "i32" ? 32 : 64;
    if (value < -(2n ** BigInt(bits - 1)) || value >= 2n ** BigInt(bits))
      throw new Error(`${text} does not fit an ${type}`);
    return type === "i32" ? Number(BigInt.asIntN(32, value)) : value;
  }
  if (type === "f32" || type === "f64") {
    if (text === "nan") return Number.NaN;
    if (/^[+-]?inf$/.test(text)) return text.startsWith("-") ? -Infinity : Infinity;
    const value = text.trim() === "" ? Number.NaN : Number(text);
    if (Number.isNaN(value)) throw new Error(`"${text}" is not an ${type}`);
    return value;
  }
  if (type === "externref") return text;
  throw new Error(`an argument of type ${type} cannot be given as text`);
}

/** A function's type, as the text format writes it. */
export function showSignature({ params, results }: Signature): string {
  return [
    ...(params.length > 0 ? [`(param ${params.join(" ")})`] : []),
    ...(results.length > 0 ? [`(result ${results.join(" ")})`] : []),
  ].join(" ");
}

/**
 * The standard's names for a trap (the texts of its test suite), by what V8,
 * SpiderMonkey and JavaScriptCore say. The first that matches counts. Two names
 * where an engine has one message for both.
 */
const TRAPS: [RegExp, string][] = [
  [/unreachable/i, "unreachable"],
  [/(divide|division|remainder) by zero/i, "integer divide by zero"],
  [/invalid conversion/i, "invalid conversion to integer"],
  [
    /unrepresentable in integer|out of bounds trunc/i,
    "integer overflow or invalid conversion to integer",
  ],
  [/integer overflow|result unrepresentable/i, "integer overflow"],
  // V8's, for an empty entry too.
  [/function signature mismatch/i, "uninitialized element or indirect call type mismatch"],
  [/signature.*match/i, "indirect call type mismatch"],
  [/illegal cast|bad cast|cast failure|failed to cast/i, "cast failure"],
  [/call stack|too much recursion|stack overflow/i, "call stack exhausted"],
];

/** The instruction an engine's message names: JavaScriptCore's do. */
const NAMED = /\b(?:call_indirect|call_ref|(?:array|table|memory|struct|i31|ref)\.[a-z]\w*)/;

/** What an access past an end is past, by its instruction. */
function outOfBounds(message: string, instruction: string): string {
  const segment = /segment/i.test(message);
  if (/call_indirect$/.test(instruction)) return "undefined element";
  if (instruction === "array.new_data") return "out of bounds memory access";
  if (instruction === "array.new_elem") return "out of bounds table access";
  if (instruction === "array.init_data" || instruction === "array.init_elem") {
    // Past the array, or past the segment.
    const other = instruction === "array.init_data" ? "memory access" : "table access";
    if (segment) return `out of bounds ${other}`;
    if (!/array element/i.test(message)) return `out of bounds array access or ${other}`;
  }
  if (/^array\./.test(instruction) || /array element/i.test(message))
    return "out of bounds array access";
  if (/^(table|elem)\./.test(instruction) || /table|element/i.test(message))
    return "out of bounds table access";
  return "out of bounds memory access";
}

/** What was null, by the instruction that needs it. */
function nullReference(instruction: string): string {
  if (/call_indirect$/.test(instruction)) return "uninitialized element";
  if (/call_ref$/.test(instruction)) return "null function reference";
  const type = { array: "array", struct: "structure", i31: "i31" }[instruction.split(".")[0] ?? ""];
  return type ? `null ${type} reference` : "null reference";
}

/**
 * An engine's words for a trap as the standard's, or as they are if they are
 * not known. `instruction`, where it is known, tells apart what an engine has
 * one message for.
 */
export function trapMessage(message: string, instruction = ""): string {
  const known = TRAPS.find(([pattern]) => pattern.test(message))?.[1];
  if (known) return known;
  const at = instruction || (NAMED.exec(message)?.[0] ?? "");
  if (/out of bounds/i.test(message)) return outOfBounds(message, at);
  if (/null/i.test(message)) return nullReference(at);
  return message;
}

/** Whether JavaScript can hold a value of `type`: it has none for a vector or an exception. */
export const holds = (type: string): boolean =>
  !/^(v128|(null)?exnref|\(ref (null )?(no)?exn\))$/.test(type);

export interface Frame {
  /** The function's index in the module. */
  index: number;
  /** Where in the binary, for an engine that says. */
  offset?: number;
}

/** The module's functions in a stack trace, the innermost first. */
export function frames(stack: string): Frame[] {
  return [...stack.matchAll(/wasm-function\[(\d+)\](?::0x([0-9a-f]+))?/g)].map((m) => ({
    index: Number(m[1]),
    ...(m[2] === undefined ? {} : { offset: Number.parseInt(m[2], 16) }),
  }));
}
