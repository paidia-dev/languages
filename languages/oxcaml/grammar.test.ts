import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type Grammar, Highlighter } from "@paidia/core/highlight";
import { generate } from "./grammar.ts";

const grammar = JSON.parse(
  await readFile(join(import.meta.dirname, "oxcaml.tmLanguage.json"), "utf8"),
) as Grammar;
const h = new Highlighter([grammar]);

/** The classes of the token that starts at `needle` in `code`. */
const classOf = (code: string, needle: string) => {
  const from = code.indexOf(needle);
  const token = h.tokenize("oxcaml", code).find((t) => t.from <= from && from < t.to);
  return token?.classes ?? "";
};

describe("the OxCaml grammar", () => {
  it("is what the generator writes from the OCaml grammar", async () => {
    expect(grammar).toEqual(await generate());
    expect(h.language("source.oxcaml")).toBe("oxcaml");
  });

  it("still reads OCaml", () => {
    const code = 'let x = "hi" (* note *)';
    expect(classOf(code, "let")).toMatch(/pg-t-keyword/);
    expect(classOf(code, "hi")).toMatch(/pg-t-string/);
    expect(classOf(code, "note")).toMatch(/pg-t-comment/);
  });

  it("colours the keywords of modes, and not identifiers that contain them", () => {
    const code = "let f (x : int) = exclave_ stack_ (local_ x)\nlet local_x = 1";
    for (const word of ["exclave_", "stack_", "local_ x"])
      expect(classOf(code, word)).toMatch(/pg-t-keyword/);
    expect(classOf(code, "local_x")).not.toMatch(/pg-t-keyword/);
  });

  it("colours mode annotations and modalities", () => {
    const code = "val f : int -> int @ local once @@ portable\ntype t : value mod portable";
    for (const word of ["@ local", "local once", "once", "@@", "portable", "mod"])
      expect(classOf(code, word)).toMatch(/pg-t-keyword/);
  });

  it("leaves the append operator alone: coloured as every operator is, not as a mode", () => {
    const code = "let l = xs @ ys";
    expect(classOf(code, "@")).toBe(classOf("let l = xs ^ ys", "^"));
    expect(classOf(code, "ys")).not.toMatch(/pg-t-keyword/);
  });

  it("gives no scope to markup, which themes colour as prose", () => {
    expect(JSON.stringify(grammar)).not.toMatch(/markup\./);
  });

  it("colours unboxed types, literals, tuples and kinds", () => {
    const code = "let f (x : float#) : #(int * float#) = #(#1, #2.5)\ntype t : float64";
    expect(classOf(code, "float#")).toMatch(/pg-t-keyword|pg-t-constant/);
    expect(classOf(code, "#1")).toMatch(/pg-t-constant/);
    expect(classOf(code, "#2.5")).toMatch(/pg-t-constant/);
    expect(classOf(code, "float64")).not.toBe("");
  });
});
