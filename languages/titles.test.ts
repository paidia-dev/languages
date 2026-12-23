/**
 * The table of titles in other languages (languages/titles.json, docs/plan.md L70). That it has every
 * title of every package is `checks.titles`; that a package's files fit its manifest is the
 * conformance kit's check.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import table from "./titles.json" with { type: "json" };

/** The framework's own words, by language: `@paidia/core/locales/<tag>.json`. */
const catalogues = dirname(fileURLToPath(import.meta.resolve("@paidia/core/locales/en")));
const languages = readdirSync(catalogues)
  .filter((name) => /^[\w-]+\.json$/.test(name) && !name.startsWith("en."))
  .map((name) => name.slice(0, -".json".length));

const titles: [title: string, words: Record<string, string>][] = Object.entries(table.titles);

test("a title has a note and a word in every language that the framework ships", () => {
  expect(languages).toContain("de");
  const missing = titles.flatMap(([title, words]) =>
    ["note", ...languages].filter((tag) => !words[tag]?.trim()).map((tag) => `${title}: ${tag}`),
  );
  const unknown = titles.flatMap(([title, words]) =>
    Object.keys(words)
      .filter((tag) => tag !== "note" && !languages.includes(tag))
      .map((tag) => `${title}: ${tag}`),
  );
  expect({ missing, unknown }).toEqual({ missing: [], unknown: [] });
});

test("the name of a pass and a flag stay in every language, and a word fits the protocol", () => {
  const wrong = titles.flatMap(([title, { note: _, ...words }]) => {
    const name = /^[\w-]+(?=: )|-O\w/.exec(title)?.[0] ?? "";
    return Object.entries(words)
      .filter(([, word]) => !word.includes(name) || word.length > 64)
      .map(([tag, word]) => `${title}: ${tag}: ${word}`);
  });
  expect(wrong).toEqual([]);
});

test("the list of problems is called what the framework calls it", () => {
  const theirs = languages.map((tag) => {
    const words = JSON.parse(readFileSync(`${catalogues}/${tag}.json`, "utf8"));
    return [tag, words.phraseProblems];
  });
  expect(table.titles.Problems).toMatchObject(Object.fromEntries(theirs));
});
