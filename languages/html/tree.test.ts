import { expect, test } from "vitest";
import { parsePage } from "./parse.ts";
import { type Item, treeOf } from "./tree.ts";

/** The tree as lines. The label says what the browser did, here in brackets, and so does `kind`. */
const lines = (items: Item[], depth = 0): string[] =>
  items.flatMap(({ label, kind, children }) => {
    if (kind) expect(label).toContain(`, ${kind} by the browser`);
    return [
      "  ".repeat(depth) + label.replace(/, (\w+) by the browser$/, " ($1)"),
      ...lines(children ?? [], depth + 1),
    ];
  });
const tree = (text: string, from?: number, to?: number) => lines(treeOf(parsePage(text), from, to));
/** The part of the tree in `<body>`. */
const body = (text: string) =>
  tree(text)
    .slice(tree(text).findIndex((l) => l.includes("<body")) + 1)
    .map((l) => l.slice(4));

test("what the text leaves out is added", () => {
  expect(tree("<table><tr><td>1</td></tr></table>")).toEqual([
    "<html> (added)",
    "  <head> (added)",
    "  <body> (added)",
    "    <table>",
    "      <tbody> (added)",
    "        <tr>",
    "          <td>",
    "            “1”",
  ]);
});

test("what may not stand in a table is moved before it", () => {
  expect(body("<table><p>a</p><tr><td>1</td></tr></table>").slice(0, 3)).toEqual([
    "<p> (moved)",
    "  “a”",
    "<table>",
  ]);
});

test("a paragraph ends before a block, and its end tag makes another", () => {
  expect(body("<p>a<div>b</div></p>")).toEqual([
    "<p> (closed)",
    "  “a”",
    "<div>",
    "  “b”",
    "<p> (added)",
  ]);
});

test("wrongly nested formatting is copied", () => {
  expect(body("<b><p>x</b>y</p>")).toEqual(["<b>", "<p>", "  <b> (added)", "    “x”", "  “y”"]);
});

test("an ignored tag stands where it is written", () => {
  expect(body("<div>a</span><td>b</td></div></section>")).toEqual([
    "<div>",
    // One text, which begins before the first of the tags.
    "  “ab”",
    "  </span> (ignored)",
    "  <td> (ignored)",
    "  </td> (ignored)",
    "</section> (ignored)",
  ]);
});

test("a list whose entries have no end tag is as HTML has it", () => {
  expect(body("<ul><li>a<li>b</ul>")).toEqual(["<ul>", "  <li>", "    “a”", "  <li>", "    “b”"]);
  expect(body("<div>a")).toEqual(["<div> (closed)", "  “a”"]);
  expect(body('<br><img alt=""><svg><circle r="1"/></svg>')).toEqual([
    "<br>",
    "<img alt>",
    "<svg>",
    '  <circle r="1">',
  ]);
});

test("a whole page keeps its doctype, comments and template", () => {
  expect(
    tree(
      "<!doctype html><html lang=en><head><title>T</title></head><body><!-- c --><template><p>x</p></template></body></html>",
    ),
  ).toEqual([
    "<!DOCTYPE html>",
    '<html lang="en">',
    "  <head>",
    "    <title>",
    "      “T”",
    "  <body>",
    "    <!-- c -->",
    "    <template>",
    "      <p>",
    "        “x”",
  ]);
});

test("of a page with hidden parts, the reader's and what it stands in", () => {
  const before = "<!DOCTYPE html>\n<html>\n<head><title>T</title></head>\n<body>\n<main>\n";
  const own = "<p>mine</p>";
  const text = `${before}${own}\n</main><footer>f</footer></body></html>`;
  const items = treeOf(parsePage(text), before.length, before.length + own.length);
  expect(lines(items)).toEqual(["<html>", "  <body>", "    <main>", "      <p>", "        “mine”"]);
  // Only what is the reader's own has a place to show.
  expect(items[0]?.range).toBeUndefined();
  expect(items[0]?.children?.[0]?.children?.[0]?.children?.[0]?.range).toEqual({
    start: { line: 5, character: 0 },
    end: { line: 5, character: 11 },
  });
});

test("a huge or a deep text ends in a count", () => {
  expect(tree("<p>a</p>".repeat(3000)).at(-1)).toMatch(/^ *… and \d+ more$/);
  expect(tree("<div>".repeat(5000)).at(-1)).toMatch(/… and 1 more$/);
});
