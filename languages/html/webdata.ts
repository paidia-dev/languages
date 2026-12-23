/**
 * What the two language services know of HTML and CSS: the names of elements, attributes,
 * properties and values, the syntax of a property, since when browsers have it, and MDN's page.
 *
 * The services ship it as `webCustomData.js`, from `@vscode/web-custom-data`. Its descriptions are
 * MDN's in part (CC BY-SA 2.5) and its ranking of properties is Chrome Status's (CC BY 2.5), so
 * `leanHtml` and `leanCss` keep neither. What they keep are facts, whose sources are mdn/data and
 * mdn/browser-compat-data (CC0-1.0), web-features (Apache-2.0) and Microsoft's own lists (MIT).
 * `build.ts` writes the lean form when the package is built; in the worker `htmlData` and `cssData`
 * make the services' form of it, with this package's words (words.ts) as the descriptions.
 */
import type { CSSDataV1 } from "vscode-css-languageservice";
import type { HTMLDataV1 } from "vscode-html-languageservice";
import { AT_RULES, ATTRIBUTES, ELEMENTS, PROPERTIES, STILL } from "./words.ts";

/** Facts about a name. An absent member says nothing. */
export interface Lean {
  name: string;
  /** The syntax of its value, as the CSS specifications write it. */
  syntax?: string;
  /** The at-rule in which a descriptor stands. */
  atRule?: string;
  /** Kinds of value that the service completes: `color`, `length`. */
  restrictions?: string[];
  values?: string[];
  /** The set of `valueSets` that an attribute's value comes from. */
  valueSet?: string;
  /** What a media query asks for, as `prefers-color-scheme`; `discrete`: one of its values. */
  descriptors?: Lean[];
  type?: string;
  /** An element that has no end tag. */
  void?: true;
  attributes?: Lean[];
  /** `obsolete`, `nonstandard` or `experimental`. */
  status?: string;
  /** The year since which Chrome, Edge, Firefox and Safari all have it. */
  since?: number;
  /** Which of the four do not have it. */
  lacks?: string[];
  /** Its page on MDN, after `MDN`. */
  page?: string;
}
export interface LeanHtml {
  tags: Lean[];
  globalAttributes: Lean[];
  valueSets: Lean[];
}
export interface LeanCss {
  properties: Lean[];
  atDirectives: Lean[];
  pseudoClasses: Lean[];
  pseudoElements: Lean[];
}

const MDN = "https://developer.mozilla.org/docs/Web/";
const BROWSERS = { C: "Chrome", E: "Edge", FF: "Firefox", S: "Safari" };

/** An entry of the services' data, as far as it is read here. */
interface Entry {
  name: string;
  syntax?: string;
  atRule?: string;
  restrictions?: string[];
  values?: Entry[];
  valueSet?: string;
  void?: boolean;
  attributes?: Entry[];
  descriptors?: Entry[];
  type?: string;
  /** A word in CSS's data, the support by browsers in HTML's. */
  status?: string | { baseline: string | false; baseline_low_date?: string };
  baseline?: { status: string; baseline_low_date?: string };
  browsers?: string[];
  references?: { url: string }[];
}

/** `rotateX()` for `rotateX('angle')`: the service puts in what is between the brackets, too. */
const callOf = (value: string) => value.replace(/\(.+\)$/, "()");

function lean(entry: Entry): Lean {
  const { status, baseline, browsers, references } = entry;
  const told =
    typeof status === "object"
      ? { all: status.baseline, from: status.baseline_low_date }
      : { all: baseline?.status, from: baseline?.baseline_low_date };
  const wide = told.all === "high" || told.all === "low";
  const has = (browsers ?? []).map((b) => b.replace(/[\d.]+$/, ""));
  const lacks = Object.entries(BROWSERS)
    .filter(([key]) => !has.includes(key))
    .map(([, name]) => name);
  const page = references?.find(({ url }) => url.startsWith(MDN))?.url.slice(MDN.length);
  return {
    name: entry.name,
    ...(entry.syntax ? { syntax: entry.syntax } : {}),
    ...(entry.atRule ? { atRule: entry.atRule } : {}),
    ...(entry.restrictions ? { restrictions: entry.restrictions } : {}),
    ...(entry.values ? { values: [...new Set(entry.values.map((v) => callOf(v.name)))] } : {}),
    ...(entry.valueSet ? { valueSet: entry.valueSet } : {}),
    ...(entry.void ? { void: true as const } : {}),
    ...(entry.attributes ? { attributes: entry.attributes.map(lean) } : {}),
    ...(entry.descriptors ? { descriptors: entry.descriptors.map(lean) } : {}),
    ...(entry.type ? { type: entry.type } : {}),
    ...(typeof status === "string" ? { status } : {}),
    ...(wide && told.from ? { since: Number(told.from.slice(0, 4)) } : {}),
    ...(!wide && browsers && lacks.length > 0 ? { lacks } : {}),
    ...(page ? { page } : {}),
  };
}

/** HTML's data without its texts. */
export const leanHtml = (data: HTMLDataV1): LeanHtml => ({
  tags: (data.tags as Entry[]).map(lean),
  globalAttributes: (data.globalAttributes as Entry[]).map(lean),
  valueSets: (data.valueSets as Entry[]).map(lean),
});
/** CSS's data without its texts and its ranking. */
export const leanCss = (data: CSSDataV1): LeanCss => ({
  properties: (data.properties as Entry[]).map(lean),
  atDirectives: (data.atDirectives as Entry[]).map(lean),
  pseudoClasses: (data.pseudoClasses as Entry[]).map(lean),
  pseudoElements: (data.pseudoElements as Entry[]).map(lean),
});

const STATUS: Readonly<Record<string, string>> = {
  obsolete: "Obsolete: do not use it.",
  nonstandard: "Not in any standard: do not use it.",
  experimental: "Still experimental.",
};

/** What the editor shows of a name, in Markdown. */
function about(entry: Lean, words: string | undefined, more?: string): string {
  const { syntax, status, since, lacks, page } = entry;
  const list = lacks && new Intl.ListFormat("en").format(lacks);
  return [
    words,
    more,
    syntax && `Values: \`${syntax}\``,
    (status && STATUS[status]) ??
      (since
        ? `In Chrome, Edge, Firefox and Safari since ${since}.`
        : list && `Not in every browser: missing in ${list}.`),
    page && `[MDN](${MDN}${page})`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
const markdown = (value: string) => ({ kind: "markdown" as const, value });

/** The words of `table` for a name, if it has any: a name such as `constructor` has none. */
export const wordsOf = (table: Readonly<Record<string, string>>, name: string) =>
  Object.hasOwn(table, name) ? table[name] : undefined;

/** HTML's data as the service takes it. */
export function htmlData({ tags, globalAttributes, valueSets }: LeanHtml): HTMLDataV1 {
  const attribute = (entry: Lean) => ({
    name: entry.name,
    ...(entry.valueSet ? { valueSet: entry.valueSet } : {}),
    ...(entry.values ? { values: entry.values.map((name) => ({ name })) } : {}),
    description: markdown(about(entry, wordsOf(ATTRIBUTES, entry.name))),
  });
  return {
    version: 1.1,
    tags: tags.map((entry) => ({
      name: entry.name,
      ...(entry.void ? { void: true } : {}),
      attributes: (entry.attributes ?? []).map(attribute),
      description: markdown(
        about(entry, wordsOf(ELEMENTS, entry.name), wordsOf(STILL, entry.name)),
      ),
    })),
    globalAttributes: globalAttributes.map(attribute),
    valueSets: valueSets.map(({ name, values }) => ({
      name,
      values: (values ?? []).map((value) => ({ name: value })),
    })),
  };
}

type Properties = NonNullable<CSSDataV1["properties"]>;
type AtDirectives = NonNullable<CSSDataV1["atDirectives"]>;
/** An entry that fits each of the service's lists. */
type Told = Properties[number] &
  Omit<AtDirectives[number], "descriptors"> & { descriptors?: Feature[] };
type Feature = NonNullable<AtDirectives[number]["descriptors"]>[number];

/** CSS's data as the service takes it: the properties with words of ours are offered first. */
export function cssData(data: LeanCss): CSSDataV1 {
  const entry =
    (table: Readonly<Record<string, string>>) =>
    (it: Lean): Told => ({
      name: it.name,
      // The service reads a value's kinds from here; `about` shows the syntax.
      ...(it.restrictions ? { restrictions: it.restrictions } : {}),
      ...(it.atRule ? { atRule: it.atRule } : {}),
      ...(it.values ? { values: it.values.map((name) => ({ name })) } : {}),
      ...(it.descriptors ? { descriptors: it.descriptors.map(entry({})) as Feature[] } : {}),
      ...(it.type ? { type: it.type as "discrete" } : {}),
      ...(it.status ? { status: it.status as "obsolete" } : {}),
      relevance: wordsOf(table, it.name) ? 90 : 50,
      description: markdown(about(it, wordsOf(table, it.name))),
    });
  return {
    version: 1.1,
    properties: data.properties.map(entry(PROPERTIES)),
    atDirectives: data.atDirectives.map(entry(AT_RULES)),
    pseudoClasses: data.pseudoClasses.map(entry({})),
    pseudoElements: data.pseudoElements.map(entry({})),
  };
}
