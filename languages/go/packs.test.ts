import { describe, expect, it } from "vitest";
import { remembered } from "./packs.ts";

describe("remembered", () => {
  it("asks once for a name while the answer stands", async () => {
    let asked = 0;
    const load = remembered(async (name) => `${name}${++asked}`);
    expect(await Promise.all([load("net"), load("net"), load("text")])).toEqual([
      "net1",
      "net1",
      "text2",
    ]);
    expect(await load("net")).toBe("net1");
  });

  it("asks again after a download that failed", async () => {
    let asked = 0;
    const load = remembered(async (name) => {
      if (++asked === 1) throw new TypeError(`${name} did not come`);
      return `${name} came`;
    });
    await expect(load("net")).rejects.toThrow("net did not come");
    expect(await load("net")).toBe("net came");
    expect(asked).toBe(2);
  });
});
