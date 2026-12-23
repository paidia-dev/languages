/**
 * The page that is drawn: the reader's text with the files beside it put where a browser would load
 * them. The page is one text without a network, so a stylesheet becomes a `<style>`, and an SVG
 * picture a `data:` address. What it names and is not beside the code stays as it is, and loads
 * nothing.
 */
import { type File, fileAt, isAbsolute, markupFor } from "./files.ts";
import { attribute, type Element, elementsOf, isHtml, type Parsed, parsePage } from "./parse.ts";

/** The address of a stylesheet that an element loads. */
export function stylesheetOf(element: Element): string | undefined {
  if (element.tagName !== "link" || attribute(element, "disabled") !== undefined) return undefined;
  const rel = (attribute(element, "rel") ?? "").toLowerCase().split(/\s+/);
  const loads = rel.includes("stylesheet") && !rel.includes("alternate");
  return loads ? attribute(element, "href") : undefined;
}

const URL_OF_FILE = /url\(\s*(["']?)([^"'()\s]+)\1\s*\)/gi;

/** An SVG picture as an address that needs no quotes, in CSS and in an attribute alike. */
const pictureAddress = (svg: string): string =>
  `data:image/svg+xml,${encodeURIComponent(svg).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16)}`,
  )}`;

const pictureAt = (address: string, files: readonly File[]): string | undefined => {
  const file = fileAt(address, files);
  return file && /\.svg$/i.test(file.name) ? pictureAddress(file.text) : undefined;
};

/** CSS with the pictures beside the code in it. */
const withPictures = (css: string, files: readonly File[]): string =>
  css.replace(URL_OF_FILE, (whole, _quote, address: string) => {
    const picture = pictureAt(address, files);
    return picture ? `url(${picture})` : whole;
  });

/** A stylesheet as an element. `</style` in it would end the element; to CSS `\/` is a slash too. */
function styleElement(css: string, files: readonly File[], media?: string): string {
  const on = media ? ` media="${media.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"` : "";
  return `<style${on}>${withPictures(css, files).replace(/<\/(?=style)/gi, "<\\/")}</style>`;
}

/** A change of the text: `text` in place of what stands from `from` to `to`. */
interface Edit {
  from: number;
  to: number;
  text: string;
}

function edited(text: string, edits: Edit[]): string {
  let out = "";
  let at = 0;
  for (const edit of edits.sort((a, b) => a.from - b.from)) {
    if (edit.from < at) continue;
    out += text.slice(at, edit.from) + edit.text;
    at = edit.to;
  }
  return out + text.slice(at);
}

/** The edits that put the files into a page. `own` gives the text of a stylesheet that is no file. */
function filesIn(
  { text, page }: Parsed,
  files: readonly File[],
  own: (address: string) => string | undefined = () => undefined,
): Edit[] {
  const edits: Edit[] = [];
  for (const element of elementsOf(page)) {
    const place = element.sourceCodeLocation;
    if (!place) continue;
    const address = stylesheetOf(element);
    const css = address === undefined ? undefined : (fileAt(address, files)?.text ?? own(address));
    if (css !== undefined) {
      const { startOffset: from, endOffset: to } = place;
      edits.push({ from, to, text: styleElement(css, files, attribute(element, "media")) });
      continue;
    }
    if (element.tagName === "style" && place.startTag) {
      const from = place.startTag.endOffset;
      const to = place.endTag?.startOffset ?? place.endOffset;
      edits.push({ from, to, text: withPictures(text.slice(from, to), files) });
    }
    const styles = place.attrs?.["style"];
    if (styles) {
      const { startOffset: from, endOffset: to } = styles;
      edits.push({ from, to, text: withPictures(text.slice(from, to), files) });
    }
    const source = place.attrs?.["src"];
    const picture =
      source && element.tagName === "img" && pictureAt(attribute(element, "src") ?? "", files);
    if (source && picture)
      edits.push({ from: source.startOffset, to: source.endOffset, text: `src="${picture}"` });
  }
  return edits;
}

/** The page of a text in HTML. */
export function pageOfHtml(html: string, files: readonly File[]): string {
  return edited(html, filesIn(parsePage(html), files));
}

/** Where a stylesheet goes that the markup does not name: last in the head. */
function endOfHead({ page }: Parsed): number {
  let end = 0;
  for (const node of page.childNodes)
    if (node.nodeName === "#documentType") end = node.sourceCodeLocation?.endOffset ?? end;
  for (const element of elementsOf(page)) {
    const place = element.sourceCodeLocation;
    if (element.tagName === "html") end = place?.startTag?.endOffset ?? end;
    else if (element.tagName === "head" && isHtml(element)) {
      if (place?.endTag) return place.endTag.startOffset;
      return element.childNodes.reduce(
        (last, node) => Math.max(last, node.sourceCodeLocation?.endOffset ?? 0),
        place?.startTag?.endOffset ?? end,
      );
    }
  }
  return end;
}

/**
 * The page of a stylesheet. The first `<link rel="stylesheet">` of the markup whose name is no file
 * beside the code is the reader's; without one, the rules go last in the head.
 */
export function pageOfCss(css: string, files: readonly File[]): string {
  const markup = markupFor(files);
  const parsed = parsePage(markup);
  let named = false;
  const edits = filesIn(parsed, files, (address) => {
    if (named || isAbsolute(address)) return;
    named = true;
    return css;
  });
  if (!named) {
    const at = endOfHead(parsed);
    // Before what else begins there, so that the page's markup stays as it is.
    edits.unshift({ from: at, to: at, text: styleElement(css, files) });
  }
  return edited(markup, edits);
}
