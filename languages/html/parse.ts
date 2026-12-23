/**
 * The page as a browser reads it, by parse5, which follows the HTML standard's own algorithm: the
 * tree with the places of its nodes in the text, the errors that the standard names, and every tag
 * the text has, so that one without a node in the tree is known to be ignored.
 */
import {
  type DefaultTreeAdapterTypes,
  type DefaultTreeAdapterMap,
  Parser,
  type ParserError,
  type Token,
} from "parse5";

export type Node = DefaultTreeAdapterTypes.ChildNode;
export type Element = DefaultTreeAdapterTypes.Element;
export type Page = DefaultTreeAdapterTypes.Document;

/** A tag of the text. */
export interface Tag {
  name: string;
  from: number;
  to: number;
  closing: boolean;
}

export interface Parsed {
  text: string;
  page: Page;
  errors: ParserError[];
  tags: Tag[];
}

class Recorder extends Parser<DefaultTreeAdapterMap> {
  readonly tags: Tag[] = [];

  #add({ tagName: name, location }: Token.TagToken, closing: boolean) {
    if (location)
      this.tags.push({ name, from: location.startOffset, to: location.endOffset, closing });
  }
  override onStartTag(token: Token.TagToken): void {
    this.#add(token, false);
    super.onStartTag(token);
  }
  override onEndTag(token: Token.TagToken): void {
    this.#add(token, true);
    super.onEndTag(token);
  }
}

export function parsePage(text: string): Parsed {
  const errors: ParserError[] = [];
  const parser = new Recorder({
    sourceCodeLocationInfo: true,
    // Nor do scripts run in the page that is drawn: what a <noscript> holds is shown.
    scriptingEnabled: false,
    onParseError: (error) => errors.push(error),
  });
  parser.tokenizer.write(text, true);
  return { text, page: parser.document, errors, tags: parser.tags };
}

export const isElement = (node: Node | Page): node is Element => "tagName" in node;

/** What a node holds: a `<template>` holds a document of its own. */
export const childrenOf = (node: Node | Page): readonly Node[] =>
  "content" in node ? node.content.childNodes : "childNodes" in node ? node.childNodes : [];

/** Every element, in the order of the tree. */
export function* elementsOf(root: Node | Page): Generator<Element> {
  // A stack of its own: a text may nest its elements deeper than a call may go.
  const open: Node[] = [...childrenOf(root)].reverse();
  for (let node = open.pop(); node; node = open.pop()) {
    if (!isElement(node)) continue;
    yield node;
    for (const child of [...childrenOf(node)].reverse()) open.push(child);
  }
}

export const attribute = (element: Element, name: string): string | undefined =>
  element.attrs.find((a) => a.name === name)?.value;

const HTML = "http://www.w3.org/1999/xhtml";
/** Whether an element is HTML's, not SVG's or MathML's. */
export const isHtml = (element: Element): boolean => element.namespaceURI === HTML;
