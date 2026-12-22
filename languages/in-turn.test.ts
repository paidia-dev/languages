import { expect, test } from "vitest";
import { inTurn } from "./in-turn.ts";

test("a run starts when the one before has ended, also by an error, and not after its Stop", async () => {
  const turn = inTurn();
  const { signal } = new AbortController();
  const stop = new AbortController();
  const seen: string[] = [];
  let end = () => {};
  const first = turn(signal, async () => {
    seen.push("first");
    await new Promise<void>((resolve) => (end = resolve));
    seen.push("first ended");
    throw new Error("broken");
  });
  const stopped = turn(stop.signal, async () => seen.push("stopped"));
  const last = turn(signal, async () => seen.push("last"));
  await new Promise((resolve) => setTimeout(resolve));
  expect(seen).toEqual(["first"]);
  stop.abort();
  end();
  await expect(first).rejects.toThrow("broken");
  await expect(stopped).rejects.toThrow("aborted");
  await last;
  expect(seen).toEqual(["first", "first ended", "last"]);
});
