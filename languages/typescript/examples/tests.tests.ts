import assert from "node:assert/strict";
import { test } from "node:test";

test("sums a list", () => {
  assert.equal(total([1, 2, 3]), 6);
});

test("order does not matter", () => {
  assert.equal(total([3, 1, 2]), total([1, 2, 3]));
});

test("the sum of nothing is zero", () => {
  assert.equal(total([]), 0);
});
