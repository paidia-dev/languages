import { getLanguageService } from "vscode-html-languageservice";
import { expect, test } from "vitest";
import { cssIn, cssOf } from "./regions.ts";

const service = getLanguageService();
const css = (text: string) => cssOf(text, cssIn(text, service));

test("every place is where it is in the page", () => {
  const text = '<p style="color: red">\n<style>\nb { top: 0 }\n</style>\n<i style=top:0>x</i>';
  const styles = css(text);
  expect(styles).toHaveLength(text.length);
  expect(styles.split("\n").map((line) => line.trim())).toEqual([
    "__{color: red}",
    "",
    "b { top: 0 }",
    "",
    "__{top:0}",
  ]);
  for (const part of ["color: red", "b { top: 0 }", "top:0"])
    expect(styles.indexOf(part)).toBe(text.indexOf(part));
});

test("what is being typed is CSS already", () => {
  expect(css('<p style="col').trim()).toBe("__{col}");
  expect(css("<style>p { col").trim()).toBe("p { col");
});

test("nothing where a rule would move a line, or HTML reads the value first", () => {
  expect(css('<p style=\n"top: 0">').trim()).toBe("");
  expect(css('<p style="content: &quot;x&quot;">').trim()).toBe("");
  expect(css("<p style=top:0\n>").trim()).toBe("");
});
