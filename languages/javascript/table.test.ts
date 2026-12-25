import { expect, test } from "vitest";
import { tableOf } from "./table.ts";

/** The table of a value of which nothing is left out. */
const drawn = (...given: Parameters<typeof tableOf>) => {
  const { table, left } = tableOf(...given);
  expect(left).toBeUndefined();
  return table;
};

test("console.table's rows and columns are Node.js's", () => {
  expect(drawn([{ name: "a", n: 1 }, { name: "b", z: [1] }, 5])).toEqual({
    columns: ["(index)", "name", "n", "z", "Values"],
    rows: [
      [0, "a", 1, null, null],
      [1, "b", null, "[ 1 ]", null],
      [2, null, null, null, 5],
    ],
  });
  expect(drawn({ x: [1, Number.NaN], y: { 0: undefined } })).toEqual({
    columns: ["(index)", "0", "1"],
    rows: [
      ["x", 1, "NaN"],
      ["y", "undefined", null],
    ],
  });
  expect(drawn([{ a: 1, b: 2 }], ["b", "c"])).toEqual({
    columns: ["(index)", "b", "c"],
    rows: [[0, 2, null]],
  });
  expect(drawn(new Map([["k", { v: 1 }]]))).toEqual({
    columns: ["(iteration index)", "Key", "Values"],
    rows: [[0, "k", "{ v: 1 }"]],
  });
  expect(drawn(new Set(["only"]))).toEqual({
    columns: ["(iteration index)", "Values"],
    rows: [[0, "only"]],
  });
});

test("a table is bounded in its rows, columns, cells and as a whole, and says what it leaves out", () => {
  const size = (data: object) => {
    const { table, left } = tableOf(data);
    expect(JSON.stringify(table).length).toBeLessThan(8_000_000);
    return [table.rows.length, table.columns.length, left];
  };
  const rows = (length: number, row: (i: number) => unknown) =>
    Array.from({ length }, (_, i) => row(i));
  expect(size(rows(500_000, (i) => ({ i })))).toEqual([10_000, 2, "490000 more rows"]);
  expect(size(new Set(rows(10_001, (i) => i)))).toEqual([10_000, 2, "1 more row"]);
  // Each row has a name of its own.
  expect(size(rows(150, (i) => ({ [`c${i}`]: i })))).toEqual([150, 101, "50 more columns"]);
  // The longest that JSON makes of a letter.
  const long = "\0".repeat(5000);
  expect(size(rows(5000, () => ({ long })))).toEqual([996, 2, "4004 more rows"]);
  expect(tableOf([long]).table.rows).toEqual([[0, `${"\0".repeat(1000)}…`]]);
});

test("a value that the language prints itself is text wherever it stands", () => {
  const own = { fields: 1 };
  const printed = (value: unknown) => (value === own ? "{:a 1}" : value);
  expect(tableOf([own, { b: own }], undefined, printed).table).toEqual({
    columns: ["(index)", "b", "Values"],
    rows: [
      [0, null, "{:a 1}"],
      [1, "{:a 1}", null],
    ],
  });
});
