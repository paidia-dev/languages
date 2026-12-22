import { expect, test } from "vitest";
import { requirable, theoriesOf, thereIs } from "./site.ts";

const theories = theoriesOf(
  ["Stdlib"],
  [
    {
      name: "coq-record-update",
      modules: ["RecordUpdate.RecordSet", "RecordUpdate.Lens"],
      bytes: 0,
      compressed: 0,
      files: [],
    },
    { name: "Mine", modules: ["Mine.Greeting"], bytes: 0, compressed: 0, files: [] },
  ],
);
const at = (text: string) => requirable(text, text.length, theories);

test("the roots are the package's own and the site's, each once", () => {
  expect(thereIs(theories)).toBe("This playground has Stdlib, RecordUpdate, Mine.");
});

test("a Require is completed with what is there, below what it is From", () => {
  expect(at("From Mine Require Import Gr")).toEqual({ typed: "Gr", names: ["Greeting"] });
  expect(at("From RecordUpdate Require Import RecordSet Le")).toEqual({
    typed: "Le",
    names: ["RecordSet", "Lens"],
  });
  expect(at("Require Mine.")).toEqual({
    typed: "Mine.",
    names: ["RecordUpdate.RecordSet", "RecordUpdate.Lens", "Mine.Greeting"],
  });
});

test("nothing is completed where no module is named", () => {
  expect(at("From Mine Require Import Greeting. Check gr")).toBeUndefined();
  expect(at("Definition x := 1")).toBeUndefined();
});
