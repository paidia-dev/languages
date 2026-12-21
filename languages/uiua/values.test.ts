import { expect, test } from "vitest";
import { errorItems, valueItems } from "./values.ts";

test("text values share an item, a picture stands alone, and the order is the stack's", () => {
  expect(valueItems([{ text: "1" }, { text: "2" }, { svg: "<svg/>" }, { text: "3" }])).toEqual([
    { kind: "text/plain", data: "1\n2\n" },
    { kind: "image/svg+xml", data: "<svg/>" },
    { kind: "text/plain", data: "3\n" },
  ]);
});

test("an error's places leave out the hidden lines before the document", () => {
  const range = (line: number) => ({ start: { line, character: 0 }, end: { line, character: 1 } });
  const [report, places] = errorItems(
    {
      ok: false,
      values: [],
      report: "Error: no\n  at 3:1\n3 | ⍤0\n    ─\n  in F at 1:4",
      diagnostics: [
        { range: range(2), message: "no" },
        { range: range(0), message: "hidden" },
      ],
    },
    2,
  );
  expect(report?.data).toEqual({
    stream: "stderr",
    text: "Error: no\n  at 1:1\n1 | ⍤0\n    ─\n  in F at 1:4\n",
  });
  expect(places?.data).toEqual([{ range: range(0), message: "no" }]);
});
