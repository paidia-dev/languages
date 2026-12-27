import { expect, test } from "vitest";
import { behind, newest } from "./outdated.ts";

test("the newest release is found by number, among the tags of its form", () => {
  const tags = ["v0.9.0", "v0.89.0", "v0.90.0", "v0.91.0-rc1", "v2911", "v23-03-28", "nightly"];
  expect(newest(tags, "v*")).toBe("0.90.0");
  expect(newest(["0.2.4+9.1", "0.2.5+9.1", "0.2.6+9.2"], "*+9.1")).toBe("0.2.5");
  expect(newest(["6.0.2", "6.0.3", "7.1.2"], "6.*")).toBe("6.0.3");
  expect(newest(["v23-03-28"], "v*")).toBeUndefined();
  const sdks = ["wasi-sdk-9", "wasi-sdk-35", "wasi-sdk-36-rc.1"];
  expect(newest(sdks, "wasi-sdk-*", true)).toBe("35");
});

test("a version set back is behind, the newest and a later one are not", () => {
  expect(behind("0.89.0", "0.90.0", false)).toBe(true);
  expect(behind("0.90.0", "0.90.0", false)).toBe(false);
  for (const here of ["v5.5.0", "Z3 5.5.0"]) expect(behind(here, "5.5.0", false)).toBe(false);
  expect(behind("3.9.0-RC3", "3.8.4", false)).toBe(false);
  expect(behind("3.9.0-RC3", "3.9.0", false)).toBe(true);
  expect(behind("2d0d6f4", "d370c014eb", true)).toBe(true);
  expect(behind("5d4016b", "5d4016be77", true)).toBe(false);
});
