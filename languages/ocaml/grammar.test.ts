import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type Grammar, Highlighter } from "@paidia/core/highlight";

const grammar = JSON.parse(
  await readFile(join(import.meta.dirname, "ocaml.tmLanguage.json"), "utf8"),
) as Grammar;
// No time limit on a line: on a busy machine the default one ends a line early, in other classes.
const h = new Highlighter([grammar], { tokenizeTimeLimit: 0 });

/** The classes of the token that starts at `needle` (the `nth` time) in `code`. */
const classOf = (code: string, needle: string, nth = 0) => {
  let from = -1;
  for (let i = 0; i <= nth; i++) from = code.indexOf(needle, from + 1);
  const token = h.tokenize(grammar.name, code).find((t) => t.from <= from && from < t.to);
  return token?.classes ?? "";
};

describe("the OCaml grammar's scopes", () => {
  it("has no markup scope: themes colour those as prose, with strings and italics", () => {
    expect(JSON.stringify(grammar)).not.toMatch(/markup\./);
  });

  it("colours a parameter as a parameter, not a string in italics", () => {
    const code = "let add ~x ?(y = 1) z (a : int) = x + y + z + a";
    expect(classOf(code, "z (")).toBe("pg-t-parameter");
    expect(classOf(code, "a :")).toBe("pg-t-parameter");
    expect(classOf(code, "x ?")).toBe("pg-t-parameter");
  });

  it("colours `let`, `=` and `*` as a keyword and operators, without underline or string colour", () => {
    const code = "let x = 1 * 2\ntype t = int * int";
    expect(classOf(code, "let")).toBe("pg-t-keyword");
    for (const [needle, nth] of [
      ["=", 0],
      ["*", 0],
      ["*", 1],
    ] as const) {
      const classes = classOf(code, needle, nth);
      expect(classes, `${needle} #${nth}`).toBe("pg-t-keyword");
    }
  });
});
