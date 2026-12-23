/**
 * What is wrong with a text in HTML, with places: what the parser meets (parser-problems.ts), what an
 * element may not hold or lacks (html-validate), a name that is misspelt, and the mistakes in its CSS.
 * A lone fragment is no mistake: nothing asks it for a doctype, a title or a language. Then, once each,
 * what the page drawn here does not do: run a script, load a file.
 */
import type { Diagnostic } from "@paidia/worker";
import type { LanguageService } from "vscode-html-languageservice";
import { Text } from "../text.ts";
import { stylesheetOf } from "./compose.ts";
import { HTML_FACTS } from "./facts.ts";
import { type File, fileAt, isAbsolute, leavesPage } from "./files.ts";
import { attribute, type Element, elementsOf, isHtml, parsePage } from "./parse.ts";
import { type Problem, parserProblems } from "./parser-problems.ts";
import { cssIn, cssOf } from "./regions.ts";
import { RULES } from "./says.ts";
import { similar } from "./similar.ts";
import { loadedBy, NOTHING_LOADED, Styles } from "./styles.ts";
import { ignoredTags } from "./tree.ts";
import { validate } from "./validator.ts";

const VALIDATOR = "https://html-validate.org/rules/";

/** The rules whose breach changes what the browser makes of the text. */
const SYNTAX = new Set(["close-order", "void-content", "no-implicit-close"]);

const TAGS = new Map(HTML_FACTS.tags.map((tag) => [tag.name, tag]));
const GLOBAL = HTML_FACTS.globalAttributes.map(({ name }) => name);

function suggestion(ruleId: string, message: string): string {
  if (ruleId !== "element-name") return "";
  const name = /<([^>]+)>/.exec(message)?.[1];
  const meant = name && similar(name, TAGS.keys());
  return meant ? ` Did you mean <${meant}>?` : "";
}

/** Attributes that are one mistake away from one that there is. */
function* misspelt(element: Element): Generator<Problem> {
  const tag = TAGS.get(element.tagName);
  if (!tag || !isHtml(element)) return;
  const known = [...(tag.attributes ?? []).map(({ name }) => name), ...GLOBAL];
  for (const { name } of element.attrs) {
    const place = element.sourceCodeLocation?.attrs?.[name];
    if (!place || known.includes(name) || !/^[a-z]+$/.test(name)) continue;
    const meant = similar(name, known);
    if (!meant) continue;
    const from = place.startOffset;
    const message = `<${element.tagName}> has no attribute ${name}. Did you mean ${meant}?`;
    yield { from, to: from + name.length, severity: 2, message };
  }
}

/** Where an ignored tag may stand. */
const PLACES: Readonly<Record<string, string>> = {
  caption: "a <table>",
  colgroup: "a <table>",
  col: "a <colgroup>",
  tbody: "a <table>",
  thead: "a <table>",
  tfoot: "a <table>",
  tr: "a <table>",
  td: "a row of a <table>",
  th: "a row of a <table>",
};

/** An element's attribute that names something to load, and what it names. */
const LOADS: Readonly<Record<string, readonly string[]>> = {
  img: ["src", "srcset"],
  source: ["src", "srcset"],
  video: ["src", "poster"],
  audio: ["src"],
  track: ["src"],
  iframe: ["src"],
  embed: ["src"],
  object: ["data"],
  input: ["src"],
};

/** The first thing the page would load, a stylesheet that has to be beside the code apart. */
function loaded(element: Element, files: readonly File[]): Problem | undefined {
  const places = element.sourceCodeLocation?.attrs;
  for (const name of LOADS[element.tagName] ?? []) {
    const address = attribute(element, name);
    const place = places?.[name];
    if (address === undefined || !place || !leavesPage(address)) continue;
    const there = element.tagName === "img" && name === "src" && fileAt(address, files);
    if (there && /\.svg$/i.test(there.name)) continue;
    return { from: place.startOffset, to: place.endOffset, severity: 4, message: NOTHING_LOADED };
  }
  return undefined;
}

/** The first script of an element: its own, a handler's or an address's. */
function scripted(element: Element): Problem | undefined {
  const place = element.sourceCodeLocation;
  if (!place) return undefined;
  const message = "Scripts do not run in the page drawn here.";
  if (element.tagName === "script") {
    const { startOffset: from, endOffset: to } = place.startTag ?? place;
    return { from, to, severity: 4, message };
  }
  const handler = element.attrs.find(
    ({ name, value }) => /^on[a-z]+$/.test(name) || /^\s*javascript:/i.test(value),
  );
  const at = handler && place.attrs?.[handler.name];
  return at && { from: at.startOffset, to: at.endOffset, severity: 4, message };
}

export function diagnose(
  text: string,
  files: readonly File[],
  service: LanguageService,
  /** The part of the text that is the reader's. */
  own: { from: number; to: number } = { from: 0, to: text.length },
): Diagnostic[] {
  const parsed = parsePage(text);
  const { problems, aside } = parserProblems(parsed);
  const { found: broken, judged } = validate(text, aside);
  for (const { ruleId, message, offset, size } of broken) {
    const words = RULES[ruleId]?.words(message);
    if (!words) continue;
    problems.push({
      from: offset,
      to: offset + size,
      severity: SYNTAX.has(ruleId) ? 1 : 2,
      message: words + suggestion(ruleId, message),
      code: ruleId,
      page: `${VALIDATOR}${ruleId}.html`,
    });
  }

  for (const { name, from, to, closing } of ignoredTags(
    judged === text ? parsed : parsePage(judged),
  )) {
    const place = PLACES[name];
    if (place && !closing)
      problems.push({
        from,
        to,
        severity: 1,
        message: `The browser ignores this tag: <${name}> stands only in ${place}.`,
      });
  }

  const all = [...elementsOf(parsed.page)];
  const root = all.find(({ tagName }) => tagName === "html")?.sourceCodeLocation?.startTag;
  if (root && !parsed.page.childNodes.some(({ nodeName }) => nodeName === "#documentType"))
    problems.push({
      from: root.startOffset,
      to: root.endOffset,
      severity: 2,
      message:
        "The page does not begin with <!DOCTYPE html>: a browser then follows the layout rules of very old pages.",
    });

  const hints: { script?: Problem | undefined; load?: Problem | undefined } = {};
  const seen = (problem: Problem | undefined) =>
    problem && problem.from >= own.from && problem.to <= own.to ? problem : undefined;
  for (const element of all) {
    problems.push(...misspelt(element));
    hints.script ??= seen(scripted(element));
    hints.load ??= seen(loaded(element, files));
    const address = stylesheetOf(element);
    const at = element.sourceCodeLocation?.attrs?.["href"];
    if (address === undefined || !at || fileAt(address, files) || !leavesPage(address)) continue;
    const place = { from: at.startOffset, to: at.endOffset };
    if (isAbsolute(address))
      hints.load ??= seen({ ...place, severity: 4, message: NOTHING_LOADED });
    else
      problems.push({
        ...place,
        severity: 1,
        message: `There is no file ${address.trim()} beside the code.`,
      });
  }

  const found: Diagnostic[] = [];
  for (const region of cssIn(text, service)) {
    const css = cssOf(text, [region]);
    found.push(...new Styles(css).diagnose());
    const load = loadedBy(css, files);
    hints.load ??= load && seen({ ...load, severity: 4, message: NOTHING_LOADED });
  }
  for (const hint of [hints.script, hints.load]) if (hint) problems.push(hint);

  const places = new Text(text);
  const said = new Set<string>();
  for (const { from, to, severity, message, code, page } of problems.sort(
    (a, b) => a.from - b.from,
  )) {
    // Something to see, also where the text ends.
    const start = Math.min(from, Math.max(0, text.length - 1));
    const end = Math.max(to, start + 1);
    if (said.has(`${start} ${message}`)) continue;
    said.add(`${start} ${message}`);
    found.push({
      range: places.range(start, end),
      severity,
      source: "html",
      message,
      ...(code === undefined ? {} : { code }),
      ...(page === undefined ? {} : { codeDescription: { href: page } }),
    });
  }
  const [first, last] = [places.position(own.from), places.position(own.to)];
  return found.filter(
    ({ range: { start, end } }) =>
      (start.line > first.line ||
        (start.line === first.line && start.character >= first.character)) &&
      (end.line < last.line || (end.line === last.line && end.character <= last.character + 1)),
  );
}
