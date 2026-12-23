import { expect, test } from "vitest";
import { pageOfCss, pageOfHtml } from "./compose.ts";
import { fileAt, isAbsolute, leavesPage } from "./files.ts";

const css = { name: "style.css", text: "p { color: red }" };
const svg = { name: "img/dot.svg", text: "<svg xmlns='http://www.w3.org/2000/svg'/>" };
const DOT = "data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%27%2F%3E";

test("a file is found by the address a page would use", () => {
  for (const address of ["style.css", "./style.css", "/style.css", " style.css?v=2#x "])
    expect(fileAt(address, [css])).toBe(css);
  expect(fileAt("other.css", [css])).toBeUndefined();
  expect(fileAt("https://a.example/style.css", [css])).toBeUndefined();
});

test("which addresses leave the page", () => {
  expect(["data:,x", "#a", "", "about:blank"].filter(leavesPage)).toEqual([]);
  expect(["a.png", "https://a.example/", "//a.example"].filter(leavesPage)).toHaveLength(3);
  expect(["https://a.example/", "//a.example", "mailto:a", "a.png"].map(isAbsolute)).toEqual([
    true,
    true,
    true,
    false,
  ]);
});

test("a stylesheet and a picture beside the code are put into the page", () => {
  expect(pageOfHtml('<link rel="stylesheet" href="style.css" media="print"><p>a</p>', [css])).toBe(
    '<style media="print">p { color: red }</style><p>a</p>',
  );
  expect(pageOfHtml('<img src="img/dot.svg" alt="">', [svg])).toBe(`<img src="${DOT}" alt="">`);
  expect(pageOfHtml("<style>p { background: url('img/dot.svg') }</style>", [svg])).toBe(
    `<style>p { background: url(${DOT}) }</style>`,
  );
  expect(pageOfHtml(`<p style="background: url('img/dot.svg')">`, [svg])).toBe(
    `<p style="background: url(${DOT})">`,
  );
});

test("the rest of the page stays as it is written", () => {
  const text =
    '<p>a<div>b</p><link rel="stylesheet" href="missing.css"><link rel="icon" href="style.css"><img src=x.png>';
  expect(pageOfHtml(text, [css, svg])).toBe(text);
});

test("a stylesheet cannot end its element", () => {
  const evil = { name: "style.css", text: 'p::before { content: "</style><h1>" }' };
  expect(pageOfHtml("<link rel=stylesheet href=style.css>", [evil])).toBe(
    '<style>p::before { content: "<\\/style><h1>" }</style>',
  );
});

test("rules take the place of the stylesheet that the markup names", () => {
  const page = {
    name: "index.html",
    text: '<head><link rel="stylesheet" href="https://a.example/x.css"><link rel="stylesheet" href="base.css"><link rel="stylesheet" href="own.css"></head><p>a',
  };
  const base = { name: "base.css", text: "p { margin: 0 }" };
  expect(pageOfCss("p { color: red }", [page, base])).toBe(
    '<head><link rel="stylesheet" href="https://a.example/x.css"><style>p { margin: 0 }</style><style>p { color: red }</style></head><p>a',
  );
});

test("rules that the markup does not name go last in the head", () => {
  const on = (text: string) => pageOfCss("a{}", [{ name: "page.html", text }]);
  expect(on("<p>a</p>")).toBe("<style>a{}</style><p>a</p>");
  expect(on("<!DOCTYPE html>\n<title>T</title><p>a")).toBe(
    "<!DOCTYPE html>\n<title>T</title><style>a{}</style><p>a",
  );
  expect(on("<html><head><title>T</title></head><body>a")).toBe(
    "<html><head><title>T</title><style>a{}</style></head><body>a",
  );
});

test("without markup there is a page to style", () => {
  const page = pageOfCss("h1 { color: red }", []);
  expect(page).toContain("<style>h1 { color: red }</style>");
  expect(page).toContain("<h1>A heading</h1>");
  expect(page).not.toContain("<link");
});
