import { afterAll, expect, test, vi } from "vitest";
import { gatherPrints, type Printed } from "./gather.ts";

// The module keeps the timers that are there when it loads.
vi.hoisted(() => vi.useFakeTimers());
afterAll(() => {
  vi.useRealTimers();
});

test("the first writes go at once, the rest by a timer, and a pause earns writes back", () => {
  const sent: Printed[][] = [];
  const { print, flush } = gatherPrints((printed) => sent.push(printed));

  for (let i = 0; i < 10_000; i++) print("stdout", "x");
  expect(sent.length).toBe(10_000);
  print("stdout", "a");
  print("stderr", "b");
  print("stderr", "c");
  expect(sent.length).toBe(10_000);
  vi.advanceTimersByTime(40);
  expect(sent.slice(10_000)).toEqual([
    [
      { stream: "stdout", text: "a" },
      { stream: "stderr", text: "bc" },
    ],
  ]);

  vi.advanceTimersByTime(80);
  print("stdout", "d");
  print("stdout", "e");
  expect(sent.length).toBe(10_003);
  print("stdout", "f");
  expect(sent.length).toBe(10_003);
  flush();
  expect(sent.at(-1)).toEqual([{ stream: "stdout", text: "f" }]);
});
