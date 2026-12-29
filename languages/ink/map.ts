/** The knots and stitches of a story, by the tree that inkjs parsed, and the ways between them. */
import type { Range } from "@paidia/protocol";
import type { Parsed } from "inkjs/full";
import { rangeOf } from "./story.ts";

/** Every node of the tree. */
export function* nodes(node: Parsed): Generator<Parsed> {
  yield node;
  for (const child of node.content) if (child) yield* nodes(child);
}

const FLOWS = ["Knot", "Stitch", "Function"];
export const isFlow = (node: Parsed) => FLOWS.includes(node.typeName);

/** The knot, stitch or function that a node is or is in; the story itself for its beginning. */
export function flowOf(node: Parsed): Parsed {
  let flow = node;
  while (!isFlow(flow) && flow.parent) flow = flow.parent;
  return flow;
}

/** What a divert writes to go there: `cave`, `cave.more`; "" for the story's beginning. */
export const pathOf = (flow: Parsed): string =>
  [flow.typeName === "Stitch" && flow.parent ? pathOf(flow.parent) : "", flow.identifier?.name]
    .filter(Boolean)
    .join(".");

export interface StoryMap {
  nodes: { id: string; label: string; kind?: string; range?: Range }[];
  edges: { from: string; to: string }[];
  layout: "layered";
}

/** The story as a graph. A way that goes where a variable says leads to no knot, and is left out. */
export function mapOf(story: Parsed): StoryMap {
  const all = [...nodes(story)];
  const flows = all.filter((node) => isFlow(node) && node.typeName !== "Function");
  // One arrow for all the ways between two knots.
  const ways = new Map<string, { from: string; to: string }>();
  const go = (from: string, to: string) => ways.set(`${from} ${to}`, { from, to });
  for (const flow of flows) {
    // A knot that begins with a stitch goes on into it.
    const [first] = flow.content;
    if (first?.typeName === "Stitch") go(pathOf(flow), pathOf(first));
  }
  const ends = new Set<string>();
  for (const node of all) {
    // inkjs adds the diverts of its own without a place. A target in a value is no way yet.
    if (node.typeName !== "Divert" || !node.hasOwnDebugMetadata || node.isFunctionCall) continue;
    if (node.parent?.typeName === "DivertTarget") continue;
    const end = /^-> (END|DONE)$/.exec(String(node.target))?.[1];
    const from = pathOf(flowOf(node));
    if (node.targetContent) go(from, pathOf(flowOf(node.targetContent)));
    else if (end) {
      ends.add(end);
      go(from, `-> ${end}`);
    }
  }
  return {
    nodes: [
      { id: "", label: "Start", kind: "start" },
      ...flows.map((flow) => {
        const range = rangeOf(flow.debugMetadata);
        return {
          ...{ id: pathOf(flow), label: pathOf(flow), kind: flow.typeName.toLowerCase() },
          ...(range ? { range } : {}),
        };
      }),
      ...[...ends].map((end) => ({ id: `-> ${end}`, label: end, kind: "end" })),
    ],
    edges: [...ways.values()],
    layout: "layered",
  };
}
