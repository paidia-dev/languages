/** The parameters of the outputs as MiniZinc's options (solve.ts). */
import { expect, test } from "vitest";
import { withSettings } from "./solve.ts";

test.each([
  ["a page that sets none", [], undefined, []],
  ["the defaults", [], { seconds: 60, all: false }, ["--time-limit", "60000"]],
  [
    "every solution",
    ["--solver", "chuffed"],
    { seconds: 5, all: true },
    ["--time-limit", "5000", "-a", "--solver", "chuffed"],
  ],
  ["the reader's own options", ["-a", "-t", "100"], { seconds: 5, all: true }, ["-a", "-t", "100"]],
  ["the reader's own number of solutions", ["-n", "3"], { all: true }, ["-n", "3"]],
])("%s", (_, argv, args, expected) => {
  expect(withSettings(argv, args)).toEqual(expected);
});
