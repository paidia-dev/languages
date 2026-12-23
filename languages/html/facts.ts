/**
 * The facts of the two services' data (webdata.ts). `build.ts` puts the finished facts in the place
 * of this module, and nothing in that of the services' own data, so that a built worker holds none
 * of their texts.
 */
import { getDefaultCSSDataProvider } from "vscode-css-languageservice";
import { htmlData } from "vscode-html-languageservice/lib/esm/languageFacts/data/webCustomData.js";
import { leanCss, leanHtml } from "./webdata.ts";

const css = getDefaultCSSDataProvider();

export const CSS_FACTS = leanCss({
  version: 1.1,
  properties: css.provideProperties(),
  atDirectives: css.provideAtDirectives(),
  pseudoClasses: css.providePseudoClasses(),
  pseudoElements: css.providePseudoElements(),
});
export const HTML_FACTS = leanHtml(htmlData);
