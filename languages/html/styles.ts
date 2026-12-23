/**
 * The editor's part for CSS: vscode-css-languageservice with this package's words, the values that
 * no browser takes (values.ts) and the ends of the rules (ends.ts). It serves a stylesheet and the CSS
 * in a page alike, which regions.ts gives as a stylesheet with every place where it is in the page.
 */
import type { CompletionItem, Diagnostic } from "@paidia/worker";
import type { Position, Range } from "@paidia/protocol";
import {
  getCSSLanguageService,
  type LanguageService,
  type MarkedString,
  type MarkupContent,
  newCSSDataProvider,
  type Stylesheet,
  TextDocument,
} from "vscode-css-languageservice";
import { bare, checkEnds, startOf } from "./ends.ts";
import { CSS_FACTS } from "./facts.ts";
import { type File, fileAt, leavesPage } from "./files.ts";
import { plain } from "./plain.ts";
import { similar } from "./similar.ts";
import { checkValues } from "./values.ts";
import { cssData } from "./webdata.ts";

const service: LanguageService = getCSSLanguageService({
  useDefaultDataProvider: false,
  customDataProviders: [newCSSDataProvider(cssData(CSS_FACTS))],
});
service.configure({
  validate: true,
  lint: {
    // A rule that is being written.
    emptyRules: "ignore",
  },
});

const PROPERTIES = CSS_FACTS.properties.map(({ name }) => name);

/** A hover's or a completion's contents as Markdown. */
export function markdownOf(contents: MarkupContent | MarkedString | MarkedString[]): string {
  if (Array.isArray(contents)) return contents.map(markdownOf).join("\n\n");
  if (typeof contents === "string") return contents;
  if ("kind" in contents) return contents.value;
  return `\`\`\`${contents.language}\n${contents.value}\n\`\`\``;
}

/** The message of the service's own, but for an unknown property: that gets the name that was meant. */
function wordsOf(message: string): string {
  const [, property] = /^Unknown property: '(.+)'$/.exec(message) ?? [];
  if (!property) return `${message.charAt(0).toUpperCase()}${message.slice(1).replace(/\.$/, "")}.`;
  const meant = similar(property, PROPERTIES);
  return `CSS has no property ${property}.${meant ? ` Did you mean ${meant}?` : ""}`;
}

type Marker = ReturnType<LanguageService["doValidation"]>[number];

/** How many broken places are looked at apart. */
const APART = 20;

/** Where a comment as in JavaScript begins, of which the service marks one sign of two; not in `https://`. */
const slashes = (css: string, at: number): number | undefined =>
  [at, at - 1].find((from) => css.startsWith("//", from) && css[from - 1] !== ":");

/** The broken place in a rule around `at`, with its `;`; a `//` is one to the end of its line. */
function brokenAt(css: string, at: number): { from: number; to: number } | undefined {
  const note = slashes(css, at);
  if (note !== undefined) return { from: note, to: note + css.slice(note).search(/\n|$/) };
  const plain = bare(css);
  const from = startOf(plain, at);
  const before = plain.slice(0, from);
  const inRule = before.split("{").length > before.split("}").length;
  const [part = "", end] = /^[^{};]*([{};]?)/.exec(plain.slice(at)) ?? [];
  // Where a `{` comes next it is the selector that is broken; a sign alone belongs to no declaration.
  return inRule && end !== "{" && part.length > (end ? 1 : 0)
    ? { from, to: at + part.length - (end === "}" ? 1 : 0) }
    : undefined;
}

/**
 * What the service finds. After a declaration that it cannot read, `color red`, it goes on at the next
 * `:`, also in the next rule, and takes that for broken too. So the first error of each counts, and the
 * rest is judged without that declaration.
 */
function marksIn(text: TextDocument, sheet: Stylesheet): Marker[] {
  const found: Marker[] = [];
  let css = text.getText();
  let marks = service.doValidation(text, sheet);
  while (found.length < APART) {
    const [first] = marks
      .filter(({ code }) => String(code).startsWith("css-"))
      .sort((a, b) => text.offsetAt(a.range.start) - text.offsetAt(b.range.start))
      .flatMap((mark) => {
        const place = brokenAt(css, text.offsetAt(mark.range.start));
        return place ? [{ mark, ...place }] : [];
      });
    if (!first) break;
    found.push(first.mark);
    const { from, to } = first;
    css = css.slice(0, from) + css.slice(from, to).replace(/[^\n]/g, " ") + css.slice(to);
    const rest = TextDocument.create(text.uri, "css", 1, css);
    marks = service.doValidation(rest, service.parseStylesheet(rest));
  }
  return [...found, ...marks];
}

/** A stylesheet that is open, read once for all that is asked of it. */
export class Styles {
  readonly text: TextDocument;
  readonly #sheet: Stylesheet;
  constructor(text: string, uri = "playground:///css") {
    this.text = TextDocument.create(uri, "css", 1, text);
    this.#sheet = service.parseStylesheet(this.text);
  }

  diagnose(): Diagnostic[] {
    const { text } = this;
    const css = text.getText();
    const ends = checkEnds(css);
    const open = ends.some(({ severity }) => severity === 1);
    const end = css.trimEnd().length;
    const found: Diagnostic[] = [];
    for (const { range, severity, message, code } of marksIn(text, this.#sheet)) {
      const at = text.offsetAt(range.start);
      const note = slashes(css, at);
      if (note !== undefined) {
        const message = "CSS has no comments with //: write /* and */ around one.";
        const its = { start: text.positionAt(note), end: text.positionAt(note + 2) };
        found.push({ range: its, severity: 1, source: "css", message });
        continue;
      }
      const late = at >= end;
      // It misses at the end what is missing at the rule that does not end.
      if (late && open && /css-(semicolon|rcurly)expected/.test(String(code))) continue;
      const last = end - (/[\w-]+$|\S$/.exec(css.slice(0, end))?.[0].length ?? 0);
      found.push({
        range: late ? { start: text.positionAt(last), end: text.positionAt(end) } : range,
        severity: severity ?? 1,
        source: "css",
        message: wordsOf(message),
        ...(code === undefined ? {} : { code }),
      });
    }
    // Where the punctuation is wrong, what counts as the value is a guess.
    const broken = found
      .filter((d) => d.severity === 1)
      .map(({ range }) => [text.offsetAt(range.start), text.offsetAt(range.end)] as const);
    const values = checkValues(css).filter(
      ({ from, to }) => !broken.some(([start, stop]) => start <= to + 1 && stop >= from - 1),
    );
    for (const { from, to, message, severity = 2 } of [...ends, ...values]) {
      const range = { start: text.positionAt(from), end: text.positionAt(to) };
      found.push({ range, severity, source: "css", message });
    }
    return found;
  }

  hover(position: Position): string | null {
    const hover = service.doHover(this.text, position, this.#sheet);
    return hover && markdownOf(hover.contents);
  }

  /** `names` are the classes and ids of the markup, each with its `.` or `#`. */
  completion(position: Position, names: Iterable<string> = []): CompletionItem[] {
    const { items } = service.doComplete(this.text, position, this.#sheet, {
      triggerPropertyValueCompletion: false,
      completePropertyWithSemicolon: false,
    });
    const have = new Set(items.map((item) => item.label));
    const more = this.#namesAt(position, names).filter((item) => !have.has(item.label));
    return [...plain(items), ...more];
  }

  /** The markup's names where a selector stands and a `.` or `#` was typed. */
  #namesAt(position: Position, names: Iterable<string>): CompletionItem[] {
    const before = this.text.getText().slice(0, this.text.offsetAt(position));
    const [typed, sign] = /([.#])[\w-]*$/.exec(before) ?? [];
    if (!typed) return [];
    // After `color:` with a space, or in brackets, it is a colour or a number.
    const statement = before.slice(0, -typed.length).split(/[{};]/).at(-1) ?? "";
    if (/^\s*[\w-]+\s*:\s|^\s*@|\([^)]*$/.test(statement)) return [];
    const start = { line: position.line, character: position.character - typed.length };
    return [...names]
      .filter((name) => name.startsWith(sign ?? "."))
      .map((label) => ({
        label,
        // LSP's kind of a class, and of a reference.
        kind: sign === "." ? 7 : 18,
        detail: "in the page",
        textEdit: { range: { start, end: position }, newText: label },
      }));
  }

  definition = (position: Position) => service.findDefinition(this.text, position, this.#sheet);
  references = (position: Position) => service.findReferences(this.text, position, this.#sheet);
  highlights = (position: Position) =>
    service.findDocumentHighlights(this.text, position, this.#sheet);
  prepareRename = (position: Position) =>
    service.prepareRename(this.text, position, this.#sheet) ?? null;
  rename = (position: Position, name: string) =>
    service.doRename(this.text, position, name, this.#sheet);
  folding = () => service.getFoldingRanges(this.text);
  /** The service's own fixes: the name of a property that was meant. */
  actions = (range: Range, diagnostics: Diagnostic[]) =>
    service.doCodeActions2(this.text, range, { diagnostics: diagnostics as never[] }, this.#sheet);
  format = (range: Range | undefined, tabSize: number, insertSpaces: boolean) =>
    service.format(this.text, range, { tabSize, insertSpaces });
}

const LOADED = /@import\s+(?:url\(\s*)?(["']?)([^"'()\s;]+)\1|url\(\s*(["']?)([^"'()\s]+)\3\s*\)/gi;

/** The first thing that a stylesheet would load, and that the page drawn here has not. */
export function loadedBy(
  css: string,
  files: readonly File[],
): { from: number; to: number } | undefined {
  const plain = css.replace(/\/\*.*?\*\//gs, (comment) => comment.replace(/[^\n]/g, " "));
  for (const match of plain.matchAll(LOADED)) {
    const [whole, , sheet, , address = ""] = match;
    const there = sheet === undefined && /\.svg$/i.test(fileAt(address, files)?.name ?? "");
    if (!there && leavesPage(sheet ?? address))
      return { from: match.index, to: match.index + whole.length };
  }
  return undefined;
}

export const NOTHING_LOADED =
  "The page drawn here loads nothing. A picture can be an SVG file beside the code or a data: address, a font a data: address.";
