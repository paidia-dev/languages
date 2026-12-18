import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type Grammar, Highlighter } from "@paidia/core/highlight";

const grammar = JSON.parse(
  await readFile(join(import.meta.dirname, "effekt.tmLanguage.json"), "utf8"),
) as Grammar;
const h = new Highlighter([grammar]);
const id = h.language("source.effekt") ?? "";

/** The classes of the token that starts at `needle` in `code`. */
const classOf = (code: string, needle: string) => {
  const from = code.indexOf(needle);
  const token = h.tokenize(id, code).find((t) => t.from <= from && from < t.to);
  return token?.classes ?? "";
};

describe("the Effekt grammar's additions (effekt.tmLanguage.LICENSE.md)", () => {
  it("reads two hex digits as a byte, eight as an integer, and no other count", () => {
    const code = "val b = 0xFF\nval i = 0xDEADBEEF\nval x = 0xABC\n";
    expect(classOf(code, "0xFF")).toMatch(/pg-t-constant/);
    expect(classOf(code, "0xDEADBEEF")).toMatch(/pg-t-constant/);
    expect(classOf(code, "0xABC")).not.toMatch(/pg-t-constant/);
  });

  it("reads a raw line as a string to the end of its line, with its splices", () => {
    // Effekt's splice, `${` and `}` around an expression.
    const open = ["$", "{"].join("");
    const quoted = `val q = "a ${open}name}"`;
    const string = classOf(quoted, "a ");
    expect(string).toMatch(/pg-t-string/);
    const code = `val s =\n  #| a "quoted" \\ line ${open}name}\n  #| more\nval n = 1\n`;
    for (const part of ["#|", '"quoted"', "\\ line", "more"])
      expect(classOf(code, part)).toBe(string);
    expect(classOf(code, open)).toBe(classOf(quoted, open));
    expect(classOf(code, "val n")).toMatch(/pg-t-keyword/);
  });
});
