import assert from "node:assert/strict";
import { test } from "node:test";

test("two rides are two tickets", () => {
  assert.equal(cheapest(2), 5.6);
});

test("ten rides are a ticket for the day", () => {
  assert.equal(cheapest(10), 8.4);
});

test("who stays at home pays nothing", () => {
  assert.equal(cheapest(0), 0);
});
