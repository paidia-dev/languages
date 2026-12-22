import { expect, test, vi } from "vitest";
import { execute, MAX_MS } from "./execute.ts";
import type { Machine } from "./machine.ts";

test("a program's sleeps count for its limit, and its waits for input do not", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  try {
    const nap = { sleep: 0.4 * MAX_MS };
    const pauses = [nap, "input", nap, nap];
    let woken = 0;
    const machine = {
      run: () => pauses.shift() ?? { by: "exit", status: 0 },
      printed: () => [],
      type: () => {},
      wake: () => woken++,
    } as unknown as Machine;
    const end = execute(machine, {
      read: () => new Promise((resolve) => setTimeout(resolve, 3 * MAX_MS, "a line")),
      print: () => {},
      flush: () => {},
      signal: new AbortController().signal,
    });
    await vi.advanceTimersByTimeAsync(10 * MAX_MS);
    expect(await end).toEqual({ by: "time" });
    expect(woken).toBe(2);
  } finally {
    vi.useRealTimers();
  }
});
