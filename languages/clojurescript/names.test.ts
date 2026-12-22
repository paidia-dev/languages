import { expect, test } from "vitest";
import { completionItem, hover } from "./names.ts";

test("hover shows the calls and the documentation, without its indentation", () => {
  expect(
    hover({
      name: "trim",
      ns: "clojure.string",
      arglists: ["[s]", "[s & more]"],
      doc: "One.\n  Two.",
    }),
  ).toBe(
    "`clojure.string/trim`\n\n```clojurescript\n(trim s)\n(trim s & more)\n```\n\n```text\nOne.\nTwo.\n```",
  );
  expect(hover({ name: "if", special: true, arglists: ["(if test then else?)"] })).toBe(
    "`if`, special form\n\n```clojurescript\n(if test then else?)\n```",
  );
  expect(hover({ name: "now", ns: "user", arglists: ["[]"], macro: true })).toContain("(now)");
});

test("the document's names come before Clojure's, and a name replaces the one typed", () => {
  const range = { start: { line: 0, character: 1 }, end: { line: 0, character: 3 } };
  const own = completionItem(
    { name: "area", own: true, function: true, arglists: ["[w h]"] },
    range,
  );
  const other = completionItem({ name: "aget", label: "aget" }, range);
  expect(own).toMatchObject({
    label: "area",
    detail: "(area w h)",
    textEdit: { range, newText: "area" },
  });
  expect((own.sortText ?? "") < (other.sortText ?? "")).toBe(true);
});
