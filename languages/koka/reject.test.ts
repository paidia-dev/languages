import { expect, test } from "vitest";
import { namedModules } from "./reject.ts";

test("a module is named by its source path in a message", () => {
  const text =
    "/my/lib.kk(3,21): type error: types do not match\n/other/x.kk(1,1): parse warning: unused";
  expect(namedModules(text, ["my/lib", "other/x", "third"])).toEqual(["my/lib", "other/x"]);
});

test("a message that names no module of the package names none", () => {
  expect(namedModules("std/core.kk(1,1): error: x", ["my/lib"])).toEqual([]);
});
