import { expect, test } from "vitest";
import { type Panic, reason } from "./verdicts.ts";

test("the code of an assertion is told from the text of the module that failed, or not at all", () => {
  const texts = new Map([["main", "// é\nassert 1 > 2"]]);
  const failed: Panic = {
    ...{ gleam_error: "assert", message: "Assertion failed.", function: "f", file: "", line: 2 },
    ...{ module: "main", kind: "binary_operator", operator: ">", expression_start: 13, end: 18 },
    left: { kind: "expression", value: 1 },
    right: { kind: "literal", value: 2 },
  };
  const why = (more: Partial<Panic>) => reason({ ...failed, ...more }, texts, String).message;
  expect(why({})).toBe("assertion failed: 1 > 2\nleft: 1");
  expect(why({ module: "some/package" })).toBe("assertion failed\nleft: 1");
  expect(why({ module: "some/package", message: "too few" })).toBe(
    "too few\nassertion failed\nleft: 1",
  );
});
