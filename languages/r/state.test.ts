import { expect, it } from "vitest";
import { kept } from "./state.ts";

it("gives an object its own properties back", () => {
  const object: Record<string, unknown> = { a: 1, b: 2 };
  const back = kept(object);
  object["a"] = 3;
  delete object["b"];
  object["c"] = 4;
  back();
  expect(object).toEqual({ a: 1, b: 2 });
});

it("gives an array its entries and its length back", () => {
  const array: (string | null)[] = ["a", "b"];
  const back = kept(array);
  array[0] = null;
  array.push("c");
  back();
  expect(array).toEqual(["a", "b"]);
  array.length = 0;
  back();
  expect(array).toEqual(["a", "b"]);
});
