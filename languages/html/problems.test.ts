import { getLanguageService } from "vscode-html-languageservice";
import { expect, test } from "vitest";
import { Text } from "../text.ts";
import type { File } from "./files.ts";
import { diagnose } from "./problems.ts";

const service = getLanguageService();
const problems = (text: string, files: File[] = [], own?: { from: number; to: number }) =>
  diagnose(text, files, service, own).map(({ range, severity, message, code }) => {
    const places = new Text(text);
    const marked = text.slice(places.offset(range.start), places.offset(range.end));
    return { marked, severity, message, code };
  });
/** What is marked and said, an error with `!`, a hint with `?`. */
const said = (text: string, files?: File[]) =>
  problems(text, files).map(
    ({ marked, severity, message }) =>
      `${marked}${["", "!", "", "", "?"][severity ?? 1]} ${message}`,
  );

test("what a course writes on purpose is no mistake", () => {
  for (const text of [
    "",
    "Just text",
    "<p>A lone paragraph",
    "<p>One</p>\n<p>Two & three</p>",
    "<ul><li>One<li>Two</ul>",
    "<li>One</li>",
    '<button class="big" style="color: red">Save</button>',
    '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width">\n<title>T</title>\n</head>\n<body><h1>Hi</h1></body>\n</html>',
    "<table><tr><td>1</td></tr></table>",
    "<h2>First</h2><h3>Second</h3>",
    '<svg viewBox="0 0 10 10" width="20"><circle cx="5" cy="5" r="4" /></svg>',
    "<dialog open>Hi</dialog><details><summary>More</summary>Text</details><search>s</search>",
    '<button popovertarget="menu">Menu</button><div id="menu" popover>M</div>',
    '<my-element data-x="1" aria-label="A">x</my-element>',
    "<style>.empty {}</style>",
  ])
    expect([text, said(text)]).toEqual([text, []]);
});

test("a mistake is told in plain words where it stands", () => {
  expect(said("<b><i>x</b></i>")).toEqual([
    "i! <i> is not closed: </i> is missing.",
    "/b! </b> comes before the end of what is open inside: elements close in the opposite order.",
  ]);
  expect(said("<p>a<div>b</div></p>")).toEqual([
    "p This paragraph ends before the <div>: a <p> cannot hold it.",
    "/p! </p> ends nothing: no <p> is open here.",
  ]);
  // HTML lets a text leave out this </p>.
  expect(said("<p>a<p>b<ul><li>a<li>b</ul>")).toEqual([
    "p This paragraph ends before the <ul>: a <p> cannot hold it.",
  ]);
  expect(said('<img src="data:,">')).toEqual([
    'img <img> needs an alt that says what the picture shows, or alt="" for mere decoration.',
  ]);
  expect(said("<input>")).toEqual([
    "input <input> has no <label>: put one around it, or one whose for is the id of this field.",
  ]);
  expect(said('<p id="a"></p><p id="a"></p>')).toEqual([
    'a Another element has the id "a" already: an id stands once in a page.',
  ]);
  expect(said("<ul><div>x</div></ul>")).toEqual(["div <div> may not stand here in <ul>."]);
  expect(said("<h1>a</h1><h3>b</h3>")).toEqual([
    "h3 A level is left out: after the heading above comes <h2>, not <h3>.",
  ]);
  expect(said("<main>a</main><main>b</main>")).toEqual([
    "main Another <main> stands in the page: it shows one.",
  ]);
});

test("a name that is misspelt gets the one that was meant", () => {
  expect(said("<buton>x</buton>")).toEqual([
    "buton HTML has no element <buton>. Did you mean <button>?",
  ]);
  expect(said('<p clas="a">x</p>')).toEqual([
    "clas <p> has no attribute clas. Did you mean class?",
  ]);
  expect(said('<a herf="#a">x</a>')).toEqual([
    "herf <a> has no attribute herf. Did you mean href?",
  ]);
  expect(said('<p foobar="a">x</p>')).toEqual([]);
});

test("the standard's errors have its names", () => {
  expect(problems("<p>&copy 2027</p>")).toEqual([
    {
      marked: "&copy",
      severity: 1,
      message: "A ; is missing after this character's name.",
      code: "missing-semicolon-after-character-reference",
    },
  ]);
  expect(said('<p class="a" class="b">x</p>')).toEqual([
    "class! The element has this attribute already: the browser ignores the second.",
  ]);
  expect(diagnose("<div/>x</div>", [], service)[0]).toMatchObject({
    codeDescription: {
      href: "https://html.spec.whatwg.org/multipage/parsing.html#parse-error-non-void-html-element-start-tag-with-trailing-solidus",
    },
  });
});

test("what does not end is marked where it begins", () => {
  expect(said('<p>a</p>\n<a href="x>y</a>\n<p>z</p>')).toEqual([
    '="x>y</a>! This tag does not end: a quotation mark or the > is missing.',
  ]);
  expect(said("<p>a</p>\n<div")).toEqual([
    "<div! This tag does not end: a quotation mark or the > is missing.",
  ]);
  expect(said("<p>a</p>\n<!-- b\n<p>c</p>")).toEqual([
    "<!-- b! This comment does not end: --> is missing.",
  ]);
});

test("an element that takes in the rest of the page", () => {
  const rest = " The rest of the page is in it.";
  for (const name of ["title", "style", "textarea", "iframe"])
    expect(said(`<${name}>My page\n<p>Hello</p>`)).toContain(
      `${name}! <${name}> is not closed: </${name}> is missing.${rest}`,
    );
  expect(said("<script>\nif (a<b) {}\n<p>x</p>")).toContain(
    `script! <script> is not closed: </script> is missing.${rest}`,
  );
  expect(said("<title>My page")).toEqual(["title! <title> is not closed: </title> is missing."]);
  expect(said("<svg><g></g>\n<p>x</p>")).toEqual(["svg! <svg> is not closed: </svg> is missing."]);
  // The markup in it is no CSS.
  expect(said("<style>\np { top: 0 }\n/* <p> */\nb { top: 0 }\n<p>Hello</p>")).toHaveLength(1);
});

test("a tag that is being typed takes no other mark away and brings none", () => {
  const [before, after] = [
    '<!DOCTYPE html>\n<html lang="en">\n<title>T</title>\n<h1>T</h1>\n<img src="data:,">\n',
    "\n<table><tr><td>1</td></tr></table>\n<ul><div>x</div></ul>\n<input>\n</html>",
  ];
  const marks = (typed: string) =>
    problems(before + typed + after)
      .filter(({ marked }) => !marked.startsWith("<"))
      .map(({ marked }) => marked);
  for (const typed of ["<", "<d", '<div class="big"', "<b>x</b", "<br/", "x</"])
    expect([typed, marks(typed)]).toEqual([typed, ["img", "div", "input"]]);
  expect(marks("<textarea")).toEqual(["img", "textarea", "div", "input"]);
  // A tag whose other half is there counts as whole.
  expect(marks("<h2>x</h2")).toEqual(["img", "div", "input"]);
  expect(said('<p>a</p>\n<img src="data:,">\n<a href="')).toHaveLength(2);
});

test("a mark shows what is wrong, not where the parser saw it", () => {
  const marks = (text: string) => problems(text).map(({ marked }) => marked);
  expect(marks("<p>3 < 4 &eacut; &#0;</p>")).toEqual(["<", "&eacut;", "&#0;"]);
  expect(marks('<p class=>a</p><p class="a"id="b">b</p><br / class="a">')).toEqual([
    "class=",
    "id",
    "/",
  ]);
  const message = "This tag has no > of its own: the browser takes the next tag for a part of it.";
  expect(said("<p>Hi</p\n<p>Hello</p>")).toEqual([`</p! ${message}`]);
  expect(said("<h1>Hi</h1<p>Hello</p>")).toEqual([`</h1! ${message}`]);
});

test("a tag that the browser ignores", () => {
  expect(said("<div><td>1</td></div>")).toEqual([
    "<td>! The browser ignores this tag: <td> stands only in a row of a <table>.",
  ]);
});

test("a whole page is asked for what it lacks", () => {
  expect(said("<html><head></head><body>x</body></html>")).toEqual([
    "<html> The page does not begin with <!DOCTYPE html>: a browser then follows the layout rules of very old pages.",
    'html <html> needs a lang, such as lang="en": it tells a screen reader how to say the text.',
    "head <head> needs a <title> in it.",
  ]);
});

test("the CSS in a page is checked where it stands", () => {
  expect(said("<style>\np { colr: red }\n</style>")).toEqual([
    "colr CSS has no property colr. Did you mean color?",
  ]);
  expect(said('<p style="color: rde">x</p>')).toEqual([
    "rde The browser ignores this declaration: color does not take rde. Did you mean red?",
  ]);
  // What the CSS service makes of the rules after a broken declaration does not count.
  expect(said("<style>p { top 0; left: 0; right 0 }\nb { margin: 0; widht: 0 }</style>")).toEqual([
    "0! Colon expected.",
    "0! Colon expected.",
    "widht CSS has no property widht. Did you mean width?",
  ]);
  expect(said("<style>\n// a note\nb { // another\n top: 0 }</style>")).toEqual([
    "//! CSS has no comments with //: write /* and */ around one.",
    "//! CSS has no comments with //: write /* and */ around one.",
  ]);
  expect(said("<style>\np { color: red\n</style><b>x</b>")).toEqual([
    "p {! This rule does not end: } is missing.",
  ]);
  // One region's mistake is not the next one's.
  expect(said('<style>p {</style><p style="top: 0">x</p>')).toHaveLength(1);
});

test("a stylesheet has to be beside the code", () => {
  const text = '<link rel="stylesheet" href="style.css"><p>x</p>';
  expect(said(text)).toEqual(['href="style.css"! There is no file style.css beside the code.']);
  expect(said(text, [{ name: "style.css", text: "" }])).toEqual([]);
});

test("one hint for scripts and one for what is not loaded", () => {
  const script = "Scripts do not run in the page drawn here.";
  expect(said("<script>a < b</script><button onclick='x()'>x</button><script></script>")).toEqual([
    `<script>? ${script}`,
  ]);
  expect(said('<button onclick="x()">x</button>')).toEqual([`onclick="x()"? ${script}`]);
  const loads = said(
    '<link rel="stylesheet" href="https://a.example/x.css"><img alt="" src="cat.png"><style>p { background: url(b.png) }</style>',
  );
  expect(loads).toHaveLength(1);
  expect(loads[0]).toMatch(
    /^href="https:\/\/a.example\/x.css"\? The page drawn here loads nothing\./,
  );
  const files = [{ name: "a.svg", text: "<svg/>" }];
  expect(
    said('<img alt="" src="a.svg"><style>p { background: url(a.svg) }</style>', files),
  ).toEqual([]);
});

test("only the reader's part is judged, in the page that is around it", () => {
  const before = '<!DOCTYPE html><html><body><p id="a">\n';
  const own = '<b id="a">x</b><img src="data:,">';
  const text = `${before}${own}\n</p></body></html><script></script>`;
  const found = problems(text, [], { from: before.length, to: before.length + own.length });
  expect(found.map(({ marked }) => marked)).toEqual(["a", "img"]);
});

test("a text of any kind is answered", () => {
  for (const text of [
    "<",
    "</",
    "<!",
    "<!-- [html-validate-disable-next close-order] --></p>",
    "\0",
    "<p style=>",
    '<p style="&quot;">',
    "<style>",
    "<p style='color:\n",
  ])
    expect(() => said(text)).not.toThrow();
});
