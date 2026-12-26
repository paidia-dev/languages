import { expect, test } from "vitest";
import { lex } from "./lex.ts";
import { bindsInside } from "./scope.ts";

const binds = (text: string, name: string, isBound = false) =>
  bindsInside(lex(text).tokens, name, isBound);

test("a parameter, a pattern and a local declaration bind a name inside", () => {
  for (const text of [
    "fun g x = x + 1",
    "fun g 0 = 0 | g x = x",
    "fun g (y, x : int) = x",
    "val g = fn x => x",
    "val y = let val x = 2 in x end",
    "val y = let fun x n = n in x 1 end",
    "val y = case z of NONE => 0 | SOME x => x",
    "val y = f z handle Fail x => 0",
    "structure S = struct val x = 1 val y = x end",
  ])
    expect(binds(text, "x"), text).toBe(true);
});

test("a use does not, nor what the declaration binds itself", () => {
  for (const text of [
    "fun g y = x + y",
    "val y = if a = x then x else 1",
    "val y = { x = 1, z = x }",
    "fun g (y : x) = y",
    "datatype t = A of x | B of x * int",
  ])
    expect(binds(text, "x"), text).toBe(false);
  expect(binds("fun f 0 = 1 | f n = n * f (n - 1)", "f", true)).toBe(false);
  expect(binds("fun f f = f", "f", true)).toBe(true);
  expect(binds("val (a, x) = (1, 2)", "x", true)).toBe(false);
  expect(binds("datatype t = A | B of t and u = C of t", "t", true)).toBe(false);
});
