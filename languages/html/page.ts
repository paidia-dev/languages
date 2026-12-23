/**
 * The worker that draws: for HTML the page and the tree a browser makes of the text, for CSS the page
 * that the rules are for. Nothing runs here: the page is a text that the host draws in a frame of its
 * own (the framework's docs/decisions/D202.md).
 */
import { type ProduceContext, serve } from "@paidia/worker";
import type { OutputDecl } from "@paidia/protocol";
import { pageOfCss, pageOfHtml } from "./compose.ts";
import { parsePage } from "./parse.ts";
import { treeOf } from "./tree.ts";

/** Starts the worker of `html` or `css`, whose outputs are the manifest's. */
export function draw(id: "html" | "css", version: string, outputs: OutputDecl[]): void {
  const pageOf = id === "html" ? pageOfHtml : pageOfCss;
  const page = ({ document, files }: ProduceContext) => ({
    status: "ok" as const,
    items: [{ kind: "text/html", data: pageOf(document.text, files) }],
  });
  const tree = ({ document: { text }, firstLine, after }: ProduceContext) => {
    // The lines before the reader's own are hidden, and so is what follows it.
    let from = 0;
    for (let line = 0; line < firstLine; line++) from = text.indexOf("\n", from) + 1;
    const to = text.length - (after?.length ?? 0);
    return {
      status: "ok" as const,
      items: treeOf(parsePage(text), from, to).map((data) => ({
        kind: "application/vnd.playground.tree+json",
        data,
      })),
    };
  };
  serve({
    name: `${id}-page`,
    version,
    outputs,
    features: ["documentContext"],
    produce: id === "html" ? { page, tree } : { page },
  });
}
