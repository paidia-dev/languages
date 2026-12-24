/**
 * The language server of `html`: vscode-html-languageservice for the markup, the CSS part (styles.ts)
 * in `<style>` and in `style="…"`, and the problems of problems.ts. It reads the text and never
 * draws it.
 */
import type { Position, Range } from "@paidia/protocol";
import { type CompletionItem, type Diagnostic, type TextDocument, serve } from "@paidia/worker";
import {
  getLanguageService,
  type HTMLDocument,
  newHTMLDataProvider,
  TextDocument as ServiceDocument,
} from "vscode-html-languageservice";
import { stylesheetOf } from "./compose.ts";
import { HTML_FACTS } from "./facts.ts";
import { fileAt } from "./files.ts";
import { classesIn, idsIn, selectorsIn } from "./names.ts";
import { elementsOf, parsePage } from "./parse.ts";
import { diagnose } from "./problems.ts";
import { cssIn, cssOf } from "./regions.ts";
import { CAPABILITIES, editorRequests, reader } from "./requests.ts";
import { markdownOf, Styles } from "./styles.ts";
import { htmlData } from "./webdata.ts";

declare const VERSION: string;

/** The attribute at the cursor whose value is asked for: the service says it, `completion` reads it. */
const asked: { attribute: string; value: string; range: Range }[] = [];

const service = getLanguageService({
  useDefaultDataProvider: false,
  customDataProviders: [newHTMLDataProvider("html", htmlData(HTML_FACTS))],
});
service.setCompletionParticipants([
  {
    onHtmlAttributeValue: ({ attribute, value, range }) => {
      asked.push({ attribute: attribute.toLowerCase(), value, range });
    },
  },
]);

/** A text that is open, read once for all that is asked of it. */
class Page {
  readonly text: ServiceDocument;
  readonly tree: HTMLDocument;
  readonly #document: TextDocument;
  /** Its CSS as one stylesheet, so that a rule in one place finds a variable from another. */
  readonly styles: Styles;
  readonly #regions;

  constructor(document: TextDocument) {
    this.#document = document;
    this.text = ServiceDocument.create(document.uri, "html", document.version, document.text);
    this.tree = service.parseHTMLDocument(this.text);
    this.#regions = cssIn(document.text, service);
    this.styles = new Styles(cssOf(document.text, this.#regions), document.uri);
  }

  /** Whether CSS stands at a place. */
  inCss(position: Position): boolean {
    const at = this.text.offsetAt(position);
    return this.#regions.some(({ from, to }) => from <= at && at <= to);
  }

  /** The classes that the page's styles have rules for, its files' too, and the ids of the page. */
  #names(attribute: string, value: string): string[] {
    const { text, files } = this.#document;
    if (attribute === "class") {
      const sheets = [...elementsOf(parsePage(text).page)].flatMap((element) => {
        const address = stylesheetOf(element);
        return address === undefined ? [] : (fileAt(address, files)?.text ?? []);
      });
      return classesIn([this.styles.text.getText(), ...sheets].join("\n"));
    }
    if (
      /^(for|list|popovertarget|commandfor|aria-(labelledby|describedby|controls))$/.test(attribute)
    )
      return idsIn(text);
    return attribute === "href" && value.replace(/^["']/, "").startsWith("#")
      ? idsIn(text).map((id) => `#${id}`)
      : [];
  }

  completion(position: Position): CompletionItem[] {
    if (this.inCss(position))
      return this.styles.completion(position, selectorsIn(this.#document.text));
    asked.length = 0;
    const { items: all } = service.doComplete(this.text, position, this.tree);
    const { endTagStart } = this.tree.findNodeAt(this.text.offsetAt(position));
    // No script runs in the page that is drawn. An end tag is for an element that has none yet.
    const not = endTagStart === undefined ? /^on[a-z]+$/ : /^(on[a-z]+$|<\/)/;
    const items = all.filter(({ label }) => !not.test(label)) as CompletionItem[];
    const named = asked.at(-1);
    if (!named) return items;
    // One of several classes is replaced alone.
    const before = this.text.getText({ start: named.range.start, end: position });
    const word = /[^\s"']*$/.exec(before)?.[0].length ?? 0;
    const start = { line: position.line, character: position.character - word };
    const names = this.#names(named.attribute, named.value).map(
      (label): CompletionItem => ({
        label,
        // LSP's kind of a value.
        kind: 12,
        textEdit: { range: { start, end: position }, newText: label },
      }),
    );
    return [...names, ...items];
  }

  hover(position: Position): string | null {
    if (this.inCss(position)) return this.styles.hover(position);
    const hover = service.doHover(this.text, position, this.tree);
    return hover && markdownOf(hover.contents);
  }

  definition = (at: Position) => (this.inCss(at) ? this.styles.definition(at) : null);
  references = (at: Position) => (this.inCss(at) ? this.styles.references(at) : []);
  highlights = (at: Position) =>
    this.inCss(at)
      ? this.styles.highlights(at)
      : service.findDocumentHighlights(this.text, at, this.tree);
  prepareRename(at: Position): Range | null {
    if (this.inCss(at)) return this.styles.prepareRename(at);
    // The pair of tags at the place, renamed together.
    const tags = service.findDocumentHighlights(this.text, at, this.tree);
    return tags.find(({ range }) => holds(range, at))?.range ?? null;
  }
  rename = (at: Position, name: string) =>
    this.inCss(at)
      ? this.styles.rename(at, name)
      : service.doRename(this.text, at, name, this.tree);
  folding = () => service.getFoldingRanges(this.text);
  actions = (range: Range, diagnostics: Diagnostic[]) =>
    this.inCss(range.start) ? this.styles.actions(range, diagnostics) : [];
  format = (range: Range | undefined, tabSize: number, insertSpaces: boolean) =>
    service.format(this.text, range as never, {
      tabSize,
      insertSpaces,
      wrapLineLength: 0,
      // A course's markup: the head's children set in, a blank line kept.
      indentInnerHtml: false,
      extraLiners: "",
      maxPreserveNewLines: 1,
    });
}

const holds = ({ start, end }: Range, { line, character }: Position) =>
  start.line === line && start.character <= character && character <= end.character;

const pageOf = reader((document) => new Page(document));

serve({
  name: "html",
  version: VERSION,
  capabilities: {
    // Not `>`: a list with the end tag would open there, and take the Enter that begins a line.
    completionProvider: { triggerCharacters: ["<", "/", '"', "'", "=", " ", ":", "."] },
    ...CAPABILITIES,
  },
  diagnose: ({ text, files, codeStart: from, codeEnd: to }) =>
    diagnose(text, files, service, { from, to }),
  hover: (document, position) => pageOf(document).hover(position),
  completion: (document, position) => pageOf(document).completion(position),
  requests: editorRequests(pageOf),
});
