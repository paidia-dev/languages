import { expect, test } from "vitest";
import { ahead } from "./engine.ts";

test("takers that come while an instance is being made get one each", async () => {
  let made = 0;
  const take = await ahead(async () => {
    const id = ++made;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return id;
  });
  expect(await Promise.all([take(), take(), take()])).toEqual([1, 2, 3]);
});

test("an instance that fails is one taker's failure, and the next taker gets another", async () => {
  let made = 0;
  const take = await ahead(async () => {
    if (++made === 2) throw new Error("no memory");
    return made;
  });
  expect(await take()).toBe(1);
  await new Promise((resolve) => setTimeout(resolve, 5));
  await expect(take()).rejects.toThrow("no memory");
  expect(await take()).toBe(3);
});
