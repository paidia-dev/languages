import { describe, expect, test } from "vitest";
import { objectAt, readJson, readValues } from "./dzn.ts";

describe("the values MiniZinc prints", () => {
  test("a single value stays as it is written", () => {
    expect(
      readValues("x = 3;\ns = 1..4;\nb = <>;\n'odd name' = \"a;b\";\nt = (1, true);\n").map(
        ({ name, text }) => [name, text],
      ),
    ).toEqual([
      ["x", "3"],
      ["s", "1..4"],
      ["b", "<>"],
      ["'odd name'", '"a;b"'],
      ["t", "(1, true)"],
    ]);
  });

  test("an array of one dimension has its values, and its indices where they are written", () => {
    expect(
      readValues('a = [1, 2];\nc = [R: false, G: true];\nd = [5: "x, y", "z"];\ne = [];\n'),
    ).toEqual([
      { name: "a", text: "[1, 2]", list: { values: ["1", "2"] } },
      {
        name: "c",
        text: "[R: false, G: true]",
        list: { indices: ["R", "G"], values: ["false", "true"] },
      },
      {
        name: "d",
        text: '[5: "x, y", "z"]',
        list: { indices: ["5", "6"], values: ['"x, y"', '"z"'] },
      },
      { name: "e", text: "[]", list: { values: [] } },
    ]);
  });

  test("an array of two dimensions has rows, with names where they are written", () => {
    const read = (text: string) => readValues(text)[0]?.grid;
    expect(read("g = \n[| 1, 2\n | 3, 4\n |];\n")).toEqual({
      rows: [{ values: ["1", "2"] }, { values: ["3", "4"] }],
    });
    expect(read("g = \n[|    A: B:\n | R: 1, {1, 2}\n | G: 3, 4\n |];\n")).toEqual({
      columns: ["A", "B"],
      rows: [
        { index: "R", values: ["1", "{1, 2}"] },
        { index: "G", values: ["3", "4"] },
      ],
    });
  });

  test("an array of three dimensions stays text", () => {
    expect(readValues("h = array3d(1..1, 1..2, 1..1, [1, 2]);\n")).toEqual([
      { name: "h", text: "array3d(1..1, 1..2, 1..1, [1, 2])" },
    ]);
  });

  test("values as JSON, out of a line of the JSON stream", () => {
    const object = '{  "x" : 5,  "s" : { "set" : [[1,3]]},  "names" : ["a}, \\"b\\"", "c"]}';
    const line = `{"type": "solution", "output": {"raw": "{", "json": ${object}}, "sections": ["json"]}`;
    expect(objectAt(line, line.indexOf('"json": {') + 8)).toBe(object);
    expect(readJson(object)).toEqual([
      { name: "x", text: "5" },
      { name: "s", text: '{ "set" : [[1,3]]}' },
      {
        name: "names",
        text: '["a}, \\"b\\"", "c"]',
        list: { values: ['"a}, \\"b\\""', '"c"'] },
      },
    ]);
  });
});
