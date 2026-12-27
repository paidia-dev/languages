import { expect, test } from "vitest";
import { frames, holds, parseArgument, show, showResults, trapMessage } from "./values.ts";

test("results", () => {
  expect(show(Math.fround(0.1), "f32")).toBe("0.1");
  expect(show(Math.fround(16777217), "f32")).toBe("16777216");
  expect(show(0.1, "f64")).toBe("0.1");
  expect(show(-0, "f64")).toBe("-0");
  expect(show(null, "(ref null func)")).toBe("null");
  expect(showResults([1n, Number.NaN], ["i64", "f32"])).toBe("(1, NaN)");
});

test("arguments", () => {
  expect(parseArgument("4294967295", "i32")).toBe(-1);
  expect(parseArgument("-0x8000_0000", "i32")).toBe(-(2 ** 31));
  expect(parseArgument("18446744073709551615", "i64")).toBe(2n ** 64n - 1n);
  expect(parseArgument("-inf", "f32")).toBe(-Infinity);
  expect(parseArgument("1e3", "f64")).toBe(1000);
  expect(() => parseArgument("4294967296", "i32")).toThrow("does not fit an i32");
  expect(() => parseArgument("1.5", "i32")).toThrow('"1.5" is not an i32');
  expect(() => parseArgument("1", "v128")).toThrow("cannot be given as text");
});

// What V8, SpiderMonkey and JavaScriptCore say, in that order.
test.each([
  ["integer divide by zero", ["divide by zero", "integer divide by zero", "Division by zero"]],
  ["integer overflow", ["divide result unrepresentable", "integer overflow", "Integer overflow"]],
  [
    "integer overflow or invalid conversion to integer",
    ["float unrepresentable in integer range", "Out of bounds Trunc operation"],
  ],
  [
    "cast failure",
    ["illegal cast", "bad cast", "ref.cast failed to cast reference to target heap type"],
  ],
  [
    "out of bounds memory access",
    ["memory access out of bounds", "index out of bounds", "Out of bounds memory access"],
  ],
  [
    "out of bounds table access",
    [
      "table index is out of bounds",
      "table index out of bounds",
      "Out of bounds table access (evaluating 'f()')",
    ],
  ],
  [
    "call stack exhausted",
    ["Maximum call stack size exceeded", "too much recursion", "Maximum call stack size exceeded."],
  ],
])("%s, in each engine's words", (name, messages) => {
  expect(messages.map((m) => trapMessage(m))).toEqual(messages.map(() => name));
});

// The names are the standard's own tests'.
test.each([
  ["index out of bounds", "array.get", "out of bounds array access"],
  ["Out of bounds or failed to allocate in array.new_data", "", "out of bounds memory access"],
  ["element segment out of bounds", "array.new_elem", "out of bounds table access"],
  ["data segment out of bounds", "array.init_data", "out of bounds memory access"],
  ["array element access out of bounds", "array.init_elem", "out of bounds array access"],
  ["index out of bounds", "array.init_elem", "out of bounds array access or table access"],
  ["table index is out of bounds", "call_indirect", "undefined element"],
  ["Out of bounds call_indirect", "", "undefined element"],
  ["table index is out of bounds", "table.set", "out of bounds table access"],
  ["index out of bounds", "i32.load", "out of bounds memory access"],
  ["indirect call to null", "call_indirect", "uninitialized element"],
  ["indirect call signature mismatch", "call_indirect", "indirect call type mismatch"],
  [
    "function signature mismatch",
    "call_indirect",
    "uninitialized element or indirect call type mismatch",
  ],
  ["call_indirect to a null table entry", "", "uninitialized element"],
  ["dereferencing a null pointer", "struct.get", "null structure reference"],
  ["array.get to a null reference", "", "null array reference"],
  ["dereferencing a null pointer", "return_call_ref", "null function reference"],
  ["i31.get_<sx> to a null reference", "", "null i31 reference"],
  ["dereferencing a null pointer", "ref.as_non_null", "null reference"],
  ["words of a later engine", "nop", "words of a later engine"],
])("%s, at %s: %s", (message, instruction, name) => {
  expect(trapMessage(message, instruction)).toBe(name);
});

test("what JavaScript cannot hold", () => {
  const types = ["i32", "v128", "exnref", "(ref null exn)", "(ref noexn)", "externref"];
  expect(types.filter((t) => !holds(t))).toEqual(types.slice(1, 5));
});

test("the module's functions in a stack trace", () => {
  const v8 =
    "RuntimeError: x\n    at f (wasm://wasm/1a:wasm-function[2]:0x3f)\n    at run (blob:1:2)";
  expect(frames(v8)).toEqual([{ index: 2, offset: 0x3f }]);
  expect(frames("<?>.wasm-function[2]@[wasm code]")).toEqual([{ index: 2 }]);
});
