import { expect, test } from "vitest";
import { offsetAt } from "@paidia/protocol";
import { definitionOf, rangeOf, scan, tokenAt } from "./scan.ts";

const words = (source: string) => scan(source).tokens.map((t) => `${t.kind} ${t.text}`);

test("a string with a filter in it, and that filter's own strings", () => {
  expect(words('"a \\(.b | f("x)")) c" | g')).toEqual([
    'text "a \\(',
    "field .b",
    "symbol |",
    "name f",
    "symbol (",
    'text "x)"',
    "symbol )",
    'text ) c"',
    "symbol |",
    "name g",
  ]);
  expect(words('"open \\" end')).toEqual(['text "open \\" end']);
});

test("comments, formats, variables and operators", () => {
  expect(words("@csv # a | b\n.. // $ENV ?// 1.5e3")).toEqual([
    "format @csv",
    "text # a | b",
    "symbol ..",
    "symbol //",
    "variable $ENV",
    "symbol ?//",
    "symbol 1.5e3",
  ]);
});

test("the keys of an object are no functions", () => {
  const fields = (source: string) =>
    scan(source)
      .tokens.filter((t) => t.kind === "field")
      .map((t) => t.text);
  expect(fields("{map: 1, if: [map, 2], a: (1, map), length} | {(map): map}, map")).toEqual([
    "map",
    "if",
    "a",
    "length",
  ]);
});

test("a name is found at both of its ends", () => {
  const at = (marked: string) => {
    const offset = marked.indexOf("¦");
    return tokenAt(scan(marked.replace("¦", "")), offset)?.text;
  };
  expect(at("f¦(1)")).toBe("f");
  expect(at("{a:$x¦}")).toBe("$x");
  expect(at("$x¦.a")).toBe("$x");
  expect(at('"\\($x¦)"')).toBe("$x");
  expect(at("[¦f]")).toBe("f");
  expect(at(".a¦|f")).toBe(".a");
  expect(at("(¦[1])")).toBe("[");
});

test("what a filter defines, and the newest definition before a use", () => {
  const source =
    "def f(g; $x): g + $x;\n. as [$a, {b: $c}] ?// $a | label $out | def f: 1; f, $c, break $out";
  const scanned = scan(source);
  expect(scanned.definitions.map((d) => `${d.kind} ${d.text}`)).toEqual([
    "name f",
    "name g",
    "variable $x",
    "name x",
    "variable $a",
    "variable $c",
    "variable $a",
    "variable $out",
    "name f",
  ]);
  const token = tokenAt(scanned, source.indexOf("f, $c"));
  const found = token && definitionOf(scanned, token);
  expect(found?.source).toBe("def f:");
  expect(found && rangeOf(source, found.from, found.to)).toEqual({
    start: { line: 1, character: 45 },
    end: { line: 1, character: 46 },
  });
  expect(offsetAt(source, { line: 1, character: 45 })).toBe(found?.from);
});
