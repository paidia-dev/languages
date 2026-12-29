import assert from "node:assert/strict";
import { test } from "node:test";

test("takes the first letter of each word", () => {
  assert.equal(abbreviate("be right back"), "BRB");
});

test("a letter that is large already stays so", () => {
  assert.equal(abbreviate("Too Long, Didn't Read"), "TLDR");
});

test("a hyphen divides words too", () => {
  assert.equal(abbreviate("do-it-yourself"), "DIY");
});
