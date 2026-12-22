import { expect, it } from "vitest";
import { memories, type Outcome, type RunOptions, runner } from "./engine.ts";

it("gives a memory that was left to the next, with zeros where it had grown too", () => {
  const { take, leave } = memories();
  const first = take();
  const second = take();
  expect(second).not.toBe(first);
  first.grow(1);
  new Uint8Array(first.buffer).fill(7);
  leave(first);
  const next = take();
  expect(next).toBe(first);
  expect(new Uint8Array(next.buffer).every((byte) => byte === 0)).toBe(true);
});

it("runs one program after another in one R, and in a new one where that broke or did not start", async () => {
  const log: string[] = [];
  let made = 0;
  const run = await runner(async () => {
    const number = ++made;
    if (number === 2) throw new Error("no start");
    const r = {
      hasEnded: false,
      async run(code: string): Promise<Outcome> {
        log.push(`${number} runs ${code}`);
        r.hasEnded = code === "breaks";
        if (code !== "a") throw new Error(code);
        return { status: 0, reports: [], saved: [] };
      },
    };
    return r;
  });
  const options = {} as RunOptions;
  await run("a", options);
  await expect(run("fails", options)).rejects.toThrow("fails");
  await expect(run("breaks", options)).rejects.toThrow("breaks");
  await run("a", options);
  expect(log).toEqual(["1 runs a", "1 runs fails", "1 runs breaks", "3 runs a"]);
});
