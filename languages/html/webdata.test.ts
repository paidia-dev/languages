import { expect, test } from "vitest";
import { getDefaultCSSDataProvider } from "vscode-css-languageservice";
import { getLanguageService, TextDocument } from "vscode-html-languageservice";
import { htmlData as original } from "vscode-html-languageservice/lib/esm/languageFacts/data/webCustomData.js";
import { CSS_FACTS, HTML_FACTS } from "./facts.ts";
import { classesIn, idsIn, selectorsIn } from "./names.ts";
import { plain } from "./plain.ts";
import { Styles } from "./styles.ts";
import { cssData, htmlData } from "./webdata.ts";
import { AT_RULES, ATTRIBUTES, ELEMENTS, PROPERTIES } from "./words.ts";

test("the facts hold no text of the data they come from", () => {
  const facts = JSON.stringify([CSS_FACTS, HTML_FACTS]);
  // Not `toMatch`, which prints all of it.
  expect(facts.match(/"(description|relevance|browsers|baseline)":/)).toBeNull();
  const css = getDefaultCSSDataProvider().provideProperties();
  for (const { description } of [...css, ...(original.tags ?? [])]) {
    const text = typeof description === "string" ? description : description?.value;
    if (text && text.length > 40)
      expect([text, facts.includes(JSON.stringify(text).slice(1, 40))]).toEqual([text, false]);
  }
});

test("the words are for names that there are", () => {
  const names = (list: { name: string }[]) => new Set(list.map(({ name }) => name));
  const attributes = names([
    ...HTML_FACTS.globalAttributes,
    ...HTML_FACTS.tags.flatMap((tag) => tag.attributes ?? []),
  ]);
  const unknown = (words: object, known: Set<string>) =>
    Object.keys(words).filter((name) => !known.has(name));
  expect(unknown(ELEMENTS, names(HTML_FACTS.tags))).toEqual([]);
  expect(unknown(ATTRIBUTES, attributes)).toEqual([]);
  expect(unknown(PROPERTIES, names(CSS_FACTS.properties))).toEqual([]);
  expect(unknown(AT_RULES, names(CSS_FACTS.atDirectives))).toEqual([]);
});

test("a name says its use, its values, since when browsers have it, and where to read on", () => {
  const property = (name: string) =>
    cssData(CSS_FACTS).properties?.find((p) => p.name === name)?.description;
  expect(property("gap")).toEqual({
    kind: "markdown",
    value: expect.stringMatching(
      /^The room between the items of a grid, a flex box or columns\.\n\nValues: `.+`\n\nIn Chrome, Edge, Firefox and Safari since 20\d\d\.\n\n\[MDN\]\(https:\/\/developer\.mozilla\.org\/docs\/Web\/CSS\//,
    ),
  });
  const { tags } = htmlData(HTML_FACTS);
  expect(tags?.find((tag) => tag.name === "form")?.description).toEqual({
    kind: "markdown",
    value: expect.stringContaining("The page drawn here sends nothing."),
  });
});

test("a property with words is offered before one without", () => {
  const items = new Styles("p {  }").completion({ line: 0, character: 4 });
  const order = items
    .filter(({ kind }) => kind === 10)
    .sort((a, b) => ((a.sortText ?? "") < (b.sortText ?? "") ? -1 : 1))
    .map(({ label }) => label);
  expect(Object.keys(PROPERTIES)).toContain(order[0]);
  expect(order.indexOf("color")).toBeLessThan(order.indexOf("accent-color") + order.length / 2);
  expect(order.indexOf("color")).toBeLessThan(order.indexOf("alignment-baseline"));
});

test("what is put in ends where the reader types on", () => {
  const service = getLanguageService();
  const text = TextDocument.create("file:///a", "html", 1, "<p ");
  const cursor = { line: 0, character: 3 };
  const { items } = service.doComplete(text, cursor, service.parseHTMLDocument(text));
  const attribute = plain(items).find(({ label }) => label === "class");
  expect(attribute?.textEdit?.newText).toBe("class=");
  const put = new Styles("p { color: ").completion({ line: 0, character: 11 });
  expect(put.find(({ label }) => label === "rgb")?.textEdit?.newText).toBe("rgb(");
});

test("a media query's features and their values are offered", () => {
  // The editor has closed the bracket.
  const labels = (text: string) =>
    new Styles(`${text}) {}`)
      .completion({ line: 0, character: text.length })
      .map(({ label }) => label);
  expect(labels("@media (")).toContain("prefers-color-scheme");
  expect(labels("@media (prefers-color-scheme: ")).toEqual(expect.arrayContaining(["dark"]));
});

test("the classes and ids of a page and of its styles", () => {
  const page = `<p class="a b" id=x><b class='c'></b><i class="{{no}}" data-id="z">`;
  expect(selectorsIn(page)).toEqual([".a", ".b", ".c", "#x"]);
  expect(idsIn(page)).toEqual(["x"]);
  expect(classesIn(".a, p.b:hover { margin: .5em } /* .no { */ @media (x) { .c .d {} }")).toEqual([
    "a",
    "b",
    "c",
    "d",
  ]);
});
