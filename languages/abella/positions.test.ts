import { describe, expect, it } from "vitest";
import { stepTarget } from "./positions.ts";

describe("stepTarget", () => {
  const at = (line: number, character = 0) => ({ line, character });
  const ends = [at(0, 5), at(1, 5), at(2, 5)];

  it("goes a command on, and stays when there is none", () => {
    expect(stepTarget(ends, undefined, "next")).toEqual(at(0, 5));
    expect(stepTarget(ends, at(0, 5), "next")).toEqual(at(1, 5));
    expect(stepTarget(ends, at(2, 5), "next")).toEqual(at(2, 5));
  });

  it("goes a command back, or to the start", () => {
    expect(stepTarget(ends, at(1, 5), "previous")).toEqual(at(0, 5));
    expect(stepTarget(ends, at(0, 5), "previous")).toEqual(at(0));
  });

  it("goes to the last command that ends at or before a place", () => {
    expect(stepTarget(ends, undefined, at(1, 5))).toEqual(at(1, 5));
    expect(stepTarget(ends, undefined, at(1, 4))).toEqual(at(0, 5));
    expect(stepTarget(ends, undefined, at(0, 1))).toEqual(at(0));
  });
});
