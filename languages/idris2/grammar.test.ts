import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "vitest";
import { type Grammar, Highlighter } from "@paidia/core/highlight";

const grammar = JSON.parse(
  await readFile(join(import.meta.dirname, "idris2.tmLanguage.json"), "utf8"),
) as Grammar;
const h = new Highlighter([grammar]);
const id = h.language("source.idris2") ?? "";

/** What each of `parts` is in `code`: a comment, a string, a number or something else. */
const kinds = (code: string, parts: string[]) => {
  const tokens = h.tokenize(id, code);
  return parts.map((part) => {
    const from = code.indexOf(part);
    const classes = tokens.find((t) => t.from <= from && from < t.to)?.classes ?? "";
    return /pg-t-(comment|string|constant)/.exec(classes)?.[1] ?? "other";
  });
};

test("a comment ends where Idris ends it, also in a banner of dashes", () => {
  const code =
    "{-----\n in\n-- not -} here\n--- nor {--- so -} there\n-----}\nx = 1 {----} + 2 -- end -}\n3";
  expect(kinds(code, ["in", "here", "there", "x", "1", "2", "end", "3"])).toEqual([
    "comment",
    "comment",
    "comment",
    "other",
    "constant",
    "constant",
    "comment",
    "constant",
  ]);
});

test("a raw string ends at its own number of hashes", () => {
  const code = 'a = #"b "c" d"# ++ ##"e"# f"## ++ g 1\nh = ##"""\n  i """ j\n  """##\nk = 2';
  expect(kinds(code, ["c", "f", "1", "j", "2"])).toEqual([
    "string",
    "string",
    "constant",
    "string",
    "constant",
  ]);
});
