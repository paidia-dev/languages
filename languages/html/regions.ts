/** The CSS in a text in HTML: what stands in `<style>` and in the attribute `style`. */
import type { LanguageService } from "vscode-html-languageservice";
import { TokenType } from "vscode-html-languageservice";

export interface Region {
  from: number;
  to: number;
  /** Whether it is an attribute's: declarations without a selector. */
  inline: boolean;
}

/** Where the CSS of a `<style>` without an end tag ends: at the first tag that is not in a comment. */
function openEnd(text: string, from: number): number {
  for (const { 0: found, index } of text.slice(from).matchAll(/\/\*.*?\*\/|<[a-z/!]/gis))
    if (found.startsWith("<")) return from + index;
  return text.length;
}

/** The regions of a text, also of one that is being typed: the last may not be closed. */
export function cssIn(text: string, service: LanguageService): Region[] {
  const scanner = service.createScanner(text);
  const regions: Region[] = [];
  let attribute = "";
  for (let token = scanner.scan(); token !== TokenType.EOS; token = scanner.scan()) {
    const from = scanner.getTokenOffset();
    const to = scanner.getTokenEnd();
    if (token === TokenType.Styles)
      regions.push({ from, to: to < text.length ? to : openEnd(text, from), inline: false });
    else if (token === TokenType.AttributeName) attribute = scanner.getTokenText().toLowerCase();
    else if (token === TokenType.AttributeValue && attribute === "style") {
      const value = scanner.getTokenText();
      const quote = /^["']/.exec(value)?.[0];
      // A character's name in it (`&quot;`) would count as CSS: the browser reads it before.
      // So would a rule around it move the lines where a line ends just there.
      const around =
        text.slice(from - (quote ? 2 : 3), from) + (quote ? "" : text.slice(to, to + 1));
      if (value.includes("&") || around.includes("\n")) continue;
      const closed = quote !== undefined && value.length > 1 && value.endsWith(quote);
      regions.push({ from: from + (quote ? 1 : 0), to: to - (closed ? 1 : 0), inline: true });
    }
  }
  return regions;
}

const blank = (text: string): string => text.replace(/[^\n]/g, " ");

/**
 * The regions as one stylesheet with each place where it is in the text: the rest is blank, and the
 * declarations of an attribute stand in a rule of their own, whose braces take the place of the
 * quotation marks. `style=` before them leaves room for its selector.
 */
export function cssOf(text: string, regions: readonly Region[]): string {
  let css = "";
  for (const { from, to, inline } of regions) {
    css += blank(text.slice(css.length, from));
    if (inline) css = `${css.slice(0, -3)}__{`;
    css += text.slice(from, to);
    if (inline) css += "}";
  }
  return css + blank(text.slice(css.length));
}
