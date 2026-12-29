/** The parameters of the outputs as clingo's options (solve.ts). */
import { expect, test } from "vitest";
import { withSettings } from "./solve.ts";

test.each([
  ["a page that sets none", [], undefined, []],
  // An optimization goes on to its best answer set, which `--models=1` would forbid.
  ["the defaults", [], { models: 1, seconds: 60 }, ["--time-limit=60"]],
  [
    "all answer sets",
    ["-c", "n=8"],
    { models: 0, seconds: 5 },
    ["--time-limit=5", "--models=0", "-c", "n=8"],
  ],
  [
    "the reader's own options",
    ["3", "--time-limit=1"],
    { models: 0, seconds: 5 },
    ["3", "--time-limit=1"],
  ],
])("%s", (_, argv, args, expected) => {
  expect(withSettings(argv, args)).toEqual(expected);
});
