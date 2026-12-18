import { expect, test } from "vitest";
import { joinRanges, stepTarget } from "./steps.ts";

const p = (line: number, character: number) => ({ line, character });
const r = (a: number, b: number, c: number, d: number) => ({ start: p(a, b), end: p(c, d) });

test("a step goes to the end of a sentence: on, back, to a place, or nowhere", () => {
  // Three sentences and the empty one coq-lsp ends a document with.
  const spans = [r(0, 0, 0, 10), r(1, 2, 1, 8), r(1, 9, 1, 20), r(3, 0, 3, 0)];
  expect(stepTarget(spans, undefined, "next")).toEqual(p(0, 10));
  expect(stepTarget(spans, p(0, 10), "next")).toEqual(p(1, 8));
  expect(stepTarget(spans, p(1, 20), "next")).toEqual(p(1, 20));
  expect(stepTarget(spans, p(1, 8), "previous")).toEqual(p(0, 10));
  expect(stepTarget(spans, p(0, 10), "previous")).toEqual(p(0, 0));
  expect(stepTarget(spans, undefined, p(1, 19))).toEqual(p(1, 8));
  expect(stepTarget(spans, undefined, p(1, 8))).toEqual(p(1, 8));
  expect(stepTarget(spans, undefined, p(0, 3))).toEqual(p(0, 0));
});

test("ranges in order, those that touch joined, and none past the most one message holds", () => {
  expect(joinRanges([r(5, 0, 6, 0), r(0, 0, 1, 0), r(1, 0, 2, 0), r(5, 3, 5, 9)])).toEqual([
    r(0, 0, 2, 0),
    r(5, 0, 6, 0),
  ]);
  const many = Array.from({ length: 120 }, (_, i) => r(2 * i, 0, 2 * i, 1));
  const joined = joinRanges(many);
  expect(joined).toHaveLength(100);
  expect(joined.at(-1)).toEqual(r(198, 0, 238, 1));
});
