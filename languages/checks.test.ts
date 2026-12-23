import type { Item } from "@paidia/protocol";
import { expect, test } from "vitest";
import { Checks, testsOf, unequal, type Verdict } from "./checks.ts";

test("each verdict is sent as it comes, many of them together, the last ones at the end", () => {
  const sent: Item[] = [];
  const steps: string[] = [];
  const checks = new Checks({ emit: (items) => sent.push(...items), step: (s) => steps.push(s) });
  checks.begin("adds");
  checks.add({ name: "adds", ok: true });
  checks.add({ name: "fails", ok: false, message: "expected 6, got 5" });
  expect(sent.map(({ id, op, data }) => [id, op, (data as Verdict[]).length])).toEqual([
    ["verdicts", undefined, 1],
    ["verdicts", "replace", 2],
  ]);
  expect(steps).toEqual(["the test “adds”"]);

  for (let i = 0; i < 2000; i++) checks.add({ name: `${i}`, ok: true });
  expect(sent.length).toBeLessThan(200);
  checks.send();
  expect(sent.at(-1)?.data).toEqual(checks.verdicts);
  const before = sent.length;
  checks.send();
  expect(sent).toHaveLength(before);
});

test("the tests are the context's, and none is not an empty file", () => {
  const file = (role: string, text: string) => ({ role, text });
  expect(testsOf([file("setup", "a"), file("tests", "b"), file("file", "c")])).toBe("b");
  expect(testsOf([file("setup", "a")])).toBeUndefined();
  expect(testsOf([file("tests", "")])).toBe("");
});

test("a failure says what was expected and what came, after the test's own message", () => {
  expect(unequal("6", "5")).toBe("expected 6, got 5");
  expect(unequal("6", "5", "the sum")).toBe("the sum\nexpected 6, got 5");
  expect(unequal("a\nb", "a")).toBe("expected\na\nb\ngot\na");
});
