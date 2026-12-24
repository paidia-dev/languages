/**
 * The worker that draws: for HTML the page and the tree a browser makes of the text, for CSS the page
 * that the rules are for. Nothing runs here: the page is a text that the host draws in a frame of its
 * own (the framework's docs/decisions/D202.md).
 */
import { type ProduceContext, serve } from "@paidia/worker";
import { pageOfCss, pageOfHtml } from "./compose.ts";
import { parsePage } from "./parse.ts";
import { treeOf } from "./tree.ts";

/** Starts the worker of `html` or `css`, whose outputs are the manifest's. */
export function draw(id: "html" | "css", version: string): void {
  const pageOf = id === "html" ? pageOfHtml : pageOfCss;
  const page = ({ document }: ProduceContext) => ({
    status: "ok" as const,
    items: [{ kind: "text/html", data: pageOf(document.text, document.files) }],
  });
  const tree = ({ document: { text, codeStart, codeEnd } }: ProduceContext) => {
    return {
      status: "ok" as const,
      items: treeOf(parsePage(text), codeStart, codeEnd).map((data) => ({
        kind: "application/vnd.playground.tree+json",
        data,
      })),
    };
  };
  serve({
    name: `${id}-page`,
    version,
    produce: id === "html" ? { page, tree } : { page },
  });
}
