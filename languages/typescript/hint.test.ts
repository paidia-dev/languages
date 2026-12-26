import { expect, test } from "vitest";
import { withHint } from "./hint.ts";

test("only the error about a module that is not there says what there is", () => {
  const files = [{ name: "notes.txt", text: "" }];
  const hint = (code: number, message: string) =>
    withHint({ code, message }, "preact", files).message.split("\n").slice(1);
  expect(hint(2307, "Cannot find module 'lodash'.")).toEqual(["This playground has preact."]);
  expect(hint(2882, "Cannot find … import of './a.ts'.")).toEqual([
    "No file beside the code has the name a.ts.",
  ]);
  expect(hint(2307, "Cannot find module './notes.txt' or …")).toEqual([
    "notes.txt is beside the code, but an import takes .ts, .mts, .js, .mjs and .json files only.",
  ]);
  expect(hint(2322, "Type 'string' is not … 2307")).toEqual([]);
});
