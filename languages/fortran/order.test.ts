import { expect, test } from "vitest";
import { inOrder } from "./order.ts";

const file = (name: string, ...lines: string[]) => ({ name, text: lines.join("\n") });
const order = (...files: ReturnType<typeof file>[]) => inOrder(files).map(({ name }) => name);

test("a file comes after those whose modules it uses", () => {
  expect(
    order(
      file("sub.f90", "submodule (Base) impl", "contains", "module procedure f", "end submodule"),
      file(
        "top.f90",
        "module top ! the last",
        "  use, intrinsic :: iso_c_binding",
        "  use :: middle, only: g",
      ),
      file("middle.f90", "MODULE MIDDLE", "  USE base", "end module"),
      file("base.f90", "module base", "  interface", "  module function f()", "end module base"),
    ),
  ).toEqual(["base.f90", "sub.f90", "middle.f90", "top.f90"]);
});

test("modules that use each other are an error", () => {
  expect(() =>
    order(file("a.f90", "module a", "use b"), file("b.f90", "module b", "use a")),
  ).toThrow("use each other: a.f90, b.f90");
});
