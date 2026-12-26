import { expect, test } from "vitest";
import { commentAbove, placeOf } from "./own-names.ts";

test("a name is found on its line, not inside a longer one", () => {
  const place = (text: string, name: string) => placeOf({ uri: "a", text }, 1, name).range;
  const at = (start: number, end: number) => ({
    start: { line: 1, character: start },
    end: { line: 1, character: end },
  });
  expect(place("\ndef adder, add", "add")).toEqual(at(11, 14));
  expect(place("\r\nadd()", "add")).toEqual(at(0, 3));
  expect(place("\nother", "add")).toEqual(at(0, 0));
});

test("a comment is the one that ends just above, of lines or a block", () => {
  const comments = { line: /^\/\/+/, block: ["/*", "*/"] } as const;
  const above = (text: string) => commentAbove(text, text.split("\n").length - 1, comments);
  expect(above("// Not this.\n\n  // One.\n  // Two.\nf")).toBe("One.  \nTwo.");
  expect(above("/**\n * One.\n *\n * Two.\n */\nf")).toBe("One.  \n  \nTwo.");
  expect(above("// Far.\n\nf")).toBe("");
  expect(above("x = 1; // Beside it.\nf")).toBe("");
  expect(above("/* One. */ g(); /* Two. */\nf")).toBe("");
  expect(above("f")).toBe("");
});
