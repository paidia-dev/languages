import { expect, test } from "vitest";
import { programTimers } from "./timers.ts";

test("a run lasts until the last timer has fired, also one that a timer set", async () => {
  const log: string[] = [];
  const { setTimeout, clearTimeout, over } = programTimers(new AbortController().signal);
  clearTimeout(setTimeout(() => log.push("cleared"), 1));
  await new Promise((resolve) => globalThis.setTimeout(resolve, 5));
  const never = setTimeout(() => log.push("never"), 60_000);
  setTimeout(
    (name) => {
      log.push(String(name));
      Promise.resolve().then(() => {
        setTimeout(() => log.push("second"), 5);
        clearTimeout(never);
      });
    },
    1,
    "first",
  );
  await over();
  expect(log).toEqual(["first", "second"]);
});

test("a run without timers ends", () =>
  expect(programTimers(new AbortController().signal).over()).resolves.toBeUndefined());

test("what a timer throws, and a stop, end the run and drop the other timers", async () => {
  const log: string[] = [];
  const failing = programTimers(new AbortController().signal);
  failing.setTimeout(() => {
    throw new Error("boom");
  });
  failing.setTimeout(() => log.push("after"), 5);
  await expect(failing.over()).rejects.toThrow("boom");

  const stop = new AbortController();
  const stopped = programTimers(stop.signal);
  stopped.setTimeout(() => log.push("stopped"), 5);
  stop.abort(new Error("stop"));
  await expect(stopped.over()).rejects.toThrow("stop");

  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(log).toEqual([]);
});
