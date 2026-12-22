import { expect, test } from "vitest";
import { remarkItems, valueItems } from "./values.ts";

test("text values share an item, a picture stands alone, and the order is the stack's", () => {
  expect(valueItems([{ text: "1" }, { text: "2" }, { svg: "<svg/>" }, { text: "3" }])).toEqual([
    { kind: "text/plain", data: "1\n2\n" },
    { kind: "image/svg+xml", data: "<svg/>" },
    { kind: "text/plain", data: "3\n" },
  ]);
});

test("a diagnostic is at the document's line, which counts the hidden ones", () => {
  const range = (line: number) => ({ start: { line, character: 0 }, end: { line, character: 1 } });
  const items = remarkItems(
    {
      ok: false,
      values: [],
      report: "Error: no\n  at 1:1\n",
      diagnostics: [{ range: range(0), message: "no" }],
    },
    2,
  );
  expect(items.map((i) => i.data)).toEqual([
    { stream: "stderr", text: "Error: no\n  at 1:1\n" },
    [{ range: range(2), message: "no" }],
  ]);
});
