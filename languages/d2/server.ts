/**
 * The worker of the D2 package: D2's own WebAssembly reads, checks, formats and draws, in a few
 * milliseconds for a diagram of the size that people type, so one worker does all.
 *
 * A text with layers, scenarios or steps has several boards, which are the steps of one item.
 */
import type { Item, Position } from "@paidia/protocol";
import { type Server, serve, type TextDocument, traceItem } from "@paidia/worker";
import "wasm_exec";
import { note } from "../show.ts";
import * as d2 from "./d2.ts";

/** What D2 calls its kinds of completion, as LSP does: a key is a property, all else a value. */
const PROPERTY = 1;

async function start(): Promise<Server> {
  const engine = await d2.start(fetch("d2.wasm"));

  /** The places that name the shape at the cursor: none while the text has an error. */
  const same = async (document: TextDocument | undefined, position: Position) =>
    document
      ? await engine.compile(document).then(
          (compiled) => d2.sameShape(compiled, document.text, position),
          () => [],
        )
      : [];

  return {
    name: "d2",
    version: engine.version,
    capabilities: { completionProvider: { triggerCharacters: [".", " "] } },
    diagnoseAfter: 100,
    diagnose: async (document) => d2.diagnostics(document, await engine.check(document)),
    completion: async (document, position) =>
      (await engine.completions(document, position)).items
        // Some only say in words what may stand there.
        .filter(({ insertText }) => insertText)
        .map(({ label, detail, insertText, kind }) => ({
          label,
          detail,
          insertText,
          kind: kind === PROPERTY ? 10 : 12,
        })),
    requests: {
      "textDocument/formatting": async (_params, _signal, document) => {
        // A text that D2 cannot read stays as it is.
        const newText = document && (await engine.format(document.text).catch(() => undefined));
        if (!document || newText === undefined || newText === document.text) return [];
        const lines = document.text.split("\n");
        const end = { line: lines.length - 1, character: lines.at(-1)?.length ?? 0 };
        return [{ range: { start: { line: 0, character: 0 }, end }, newText }];
      },
      "textDocument/definition": async ({ position }, _signal, document) => {
        const [range] = await same(document, position);
        return range && document ? { uri: document.uri, range } : null;
      },
      "textDocument/references": async ({ position }, _signal, document) =>
        (await same(document, position)).map((range) => ({ uri: document?.uri ?? "", range })),
      "textDocument/documentHighlight": async ({ position }, _signal, document) =>
        (await same(document, position)).map((range) => ({ range })),
    },
    produce: {
      drawing: async ({ document, options }) => {
        // The first choice leaves it to D2, so that a `layout-engine` in the text holds.
        const layout =
          options["layout"] === "dagre" ? undefined : (options["layout"] as "elk" | "tala");
        const all = d2.diagnostics(document, await engine.check(document, layout));
        if (all.some(({ severity }) => severity === 1))
          return {
            status: "error",
            items: [{ kind: "application/vnd.playground.diagnostics+json", data: all }],
          };
        // What D2 finds only as it lays the shapes out has no place: a layout that it does not know.
        const compiled = await engine
          .compile(document, layout)
          .catch(({ message }: Error) => message);
        if (typeof compiled === "string") return { status: "error", items: [note(compiled)] };
        const steps: { title?: string; items: Item[] }[] = [];
        for (const board of d2.boards(compiled.diagram, compiled.graph)) {
          const { title, text } = d2.inWords(board);
          const svg = await engine.render(board.diagram, compiled.renderOptions, title);
          const data = d2.onPage(svg, board, compiled.renderOptions);
          const areas = d2.shapesIn(svg, board, document.text);
          const name = board.path.join(" / ").slice(0, 100);
          steps.push({
            ...(name && { title: name }),
            items: [{ kind: "image/svg+xml", data, text, areas }],
          });
        }
        return {
          status: "ok",
          items: steps.length > 1 ? [traceItem(steps)] : (steps[0]?.items ?? []),
        };
      },
    },
  };
}

serve(start());
