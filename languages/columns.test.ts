import { expect, it } from "vitest";
import { Columns } from "./columns.ts";

it("counts an emoji as one character for the tool and as two units for LSP", () => {
  const columns = new Columns("a\n😀é b");
  expect(columns.toCharacters({ line: 1, character: 4 })).toEqual({ line: 1, character: 3 });
  expect(columns.toUnits({ line: 1, character: 3 })).toEqual({ line: 1, character: 4 });
  // Past the end of a line or of the text.
  expect(columns.toUnits({ line: 0, character: 9 })).toEqual({ line: 0, character: 1 });
  expect(columns.toCharacters({ line: 7, character: 2 })).toEqual({ line: 7, character: 0 });
});
