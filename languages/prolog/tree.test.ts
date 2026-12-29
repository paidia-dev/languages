import { expect, test } from "vitest";
import { wide } from "../chart.ts";
import { type Term, tree } from "./tree.ts";

const t = (label: string, ...children: Term[]): Term => ({ label, children });

/** The labels of each level, from the top, in the order of the term. */
const levelsOf = (all: Term[]): string[][] =>
  all.length === 0
    ? []
    : [all.map(({ label }) => label), ...levelsOf(all.flatMap(({ children }) => children))];

test.each([
  ["a name alone", t("alone")],
  ["a name wider than what is below it", t("averywidename", t("x", t("y")), t("z"))],
  [
    "a deep argument beside flat ones, whose words reach below their neighbours",
    t(
      "s",
      t("a", t("b", t("c", t("averywidename"), t("anotherwidename")))),
      t("short"),
      t("d", t("e", t("f", t("athirdwidename"), t("g")), t("h")), t("i")),
    ),
  ],
])("the arguments stand in their order, and no label over another: %s", (_, term) => {
  const svg = String(tree("X", term, "").data);
  const drawn = [...svg.matchAll(/<text x='([\d.]+)' y='(\d+)'>(\w+)</g)].map(
    ([, x, y, label = ""]) => ({ label, x: Number(x), y: Number(y), half: wide([label]) / 2 }),
  );
  const levels = [...new Set(drawn.map(({ y }) => y))]
    .sort((a, b) => a - b)
    .map((level) => drawn.filter(({ y }) => y === level).sort((a, b) => a.x - b.x));
  expect(levels.map((labels) => labels.map(({ label }) => label))).toEqual(levelsOf([term]));
  const width = Number(/width='(\d+)'/.exec(svg)?.[1]);
  for (const labels of levels) {
    let end = -0.01;
    for (const { x, half } of labels) {
      expect(x - half).toBeGreaterThanOrEqual(end);
      end = x + half;
    }
    expect(end).toBeLessThanOrEqual(width + 0.01);
  }
});
