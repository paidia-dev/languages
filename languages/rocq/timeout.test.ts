import { expect, test } from "vitest";
import { withoutLimit } from "./timeout.ts";

test("each time limit has a warning, and only those", () => {
  const text = [
    "Timeout 5 Check 1.",
    "Set Default Timeout 10.",
    '(* Timeout 5 (* nested *) timeout 5 *) Check "Timeout 5".',
    "Goal True. timeout 3 trivial; try timeout 4 easy.",
    "Definition timeout (n : nat) := n. Check timeout 5. Check (timeout 5).",
    "Ltac go := timeout 6 trivial. Goal True. progress timeout 7 trivial.",
    "match goal with |- _ => timeout 8 trivial end.",
  ].join("\n");
  expect(withoutLimit(text).map(({ range, message }) => [range.start, message])).toEqual(
    [
      [0, 0, "Timeout 5"],
      [1, 12, "Timeout 10"],
      [3, 11, "timeout 3"],
      [3, 34, "timeout 4"],
      [5, 11, "timeout 6"],
      [5, 50, "timeout 7"],
      [6, 24, "timeout 8"],
    ].map(([line, character, limit]) => [
      { line, character },
      `Rocq has no timer in the browser: \`${limit}\` sets no limit here.`,
    ]),
  );
});
