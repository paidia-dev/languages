/**
 * What Graphviz makes of a text: the drawing, in the page's colours where the graph has none of its own,
 * the graph in words, and Graphviz's messages at the places they speak of.
 */
import { type PictureArea, type Position, type Range, positionAt } from "@paidia/protocol";
import type { Diagnostic } from "@paidia/worker";
import { instance, type Message } from "@viz-js/viz";
import { described } from "../described.ts";
import { count } from "../show.ts";

/** Graphviz's output `json0`: subgraphs first, then the nodes; an edge names them by number. */
interface Graph {
  directed: boolean;
  label?: string;
  layout?: string;
  _subgraph_cnt: number;
  objects?: {
    name: string;
    label?: string;
    tooltip?: string;
    nodes?: number[];
    style?: string;
    /** A node's middle in points, from below, and its size in inches. */
    pos?: string;
    width?: string;
    height?: string;
    /** A cluster's left, bottom, right and top. */
    bb?: string;
  }[];
  edges?: { tail: number; head: number; label?: string }[];
}

interface Drawn {
  svg: string;
  graph: Graph;
}
export interface Result {
  /** Absent where Graphviz could not read the text or do the layout. */
  drawn?: Drawn;
  messages: Message[];
}

let viz = instance();
const results = new Map<string, Result>();

/** The editor and the output ask for one text many times: the newest results are kept. */
export async function run(text: string, engine: string): Promise<Result> {
  const key = `${engine} ${text}`;
  const kept = results.get(key);
  if (kept) return kept;
  const graphviz = await viz;
  try {
    const { output, errors } = graphviz.renderFormats(text, ["svg", "json0"], { engine });
    const drawn = output && { svg: output.svg, graph: JSON.parse(output.json0) as Graph };
    const result = { ...(drawn && { drawn }), messages: joined(errors) };
    if (results.size === 4) results.delete(results.keys().next().value as string);
    results.set(key, result);
    return result;
  } catch (error) {
    // Out of memory, say. What is left of this one may be broken.
    viz = instance();
    throw new Error(`Graphviz stopped: ${(error as Error).message}`);
  }
}

/** Each message once. `mismatched tag in line 1`, `... x</i> ...` and `in label of node a` are one. */
function joined(messages: Message[]): Message[] {
  const all: Message[] = [];
  for (const { level = "error", message } of messages) {
    const last = all.at(-1);
    if (last && /^(\.\.\. |in label of | in )/.test(message))
      last.message += message.startsWith(" ") ? message : `\n${message}`;
    else all.push({ level, message: message.replace(/^Warning: /, "") });
  }
  return all.filter((a, i) => all.findIndex((b) => b.message === a.message) === i);
}

/**
 * Said twice, or of no use to the reader: the language service finds an unknown shape too, an image has a second
 * message, and the metrics have no letter beyond ASCII.
 */
const LEFT_OUT = /unknown shape|^No such file|non-ASCII character/;
/** What a message speaks of: in quotes, between dots, or beside certain words. */
const SUBJECT =
  /["'](.+?)["']|\.\.\. (.+?) \.\.\.|<(\w+)> on line|^(\S+) is not a known|\b(?:style |port |position |cluster named |format |label of \w+ |splines=)([^\s,]+)/;
/** Comments, and texts, in which two slashes begin none. */
const COMMENT = /"(?:\\[\s\S]|[^"\\])*"|\/\*[\s\S]*?\*\/|\/\/.*|^#.*/gm;

/** Graphviz names a line at most, so a message stands at the first place that has its subject. */
export function diagnostics(text: string, messages: Message[]): Diagnostic[] {
  const code = text.replace(COMMENT, (found) =>
    found.startsWith('"') ? found : found.replace(/[^\n]/g, " "),
  );
  const found = (pattern: string): Range | undefined => {
    const at = new RegExp(`(?<!\\w)${pattern}(?!\\w)`, "i").exec(code);
    return at
      ? { start: positionAt(text, at.index), end: positionAt(text, at.index + at[0].length) }
      : undefined;
  };
  return messages
    .filter(({ message }) => !LEFT_OUT.test(message))
    .map(({ level, message }) => {
      const subject = SUBJECT.exec(message)?.slice(1).find(Boolean);
      const line = Number(/ in line (\d+)/.exec(message)?.[1] ?? 1) - 1;
      const start: Position = { line, character: 0 };
      return {
        severity: level === "error" ? 1 : 2,
        source: "Graphviz",
        message,
        range: (subject && found(subject.replace(/\W/g, "\\$&"))) ||
          found("(?:di)?graph") || { start, end: { line: line + 1, character: 0 } },
      };
    });
}

/** What a graph without colours of its own is drawn with. */
const GROUND = "var(--pg-bg, #fff)";
const PLAIN: Record<string, string> = {
  none: "none",
  transparent: "transparent",
  black: "currentColor",
  white: GROUND,
  // Of `style=filled` without a colour.
  lightgrey: `color-mix(in srgb, currentColor 15%, ${GROUND})`,
};
const COLOUR = / (fill|stroke)="([^"]*)"/g;

const escaped = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

/**
 * Graphviz's SVG as the page shows it. Black on white becomes the page's text on its background. A graph
 * with other colours stays as it is, on white, because its author chose them for that.
 */
export function onPage(svg: string, title: string): string {
  const plain = [...svg.matchAll(COLOUR)].every(([, , colour = ""]) => colour in PLAIN);
  const shapes = plain
    ? svg.replace(COLOUR, (_, name, colour) => ` ${name}="${PLAIN[colour]}"`)
    : svg;
  // A letter without a colour is black.
  const head = plain ? "" : '<rect width="100%" height="100%" fill="#fff"/>';
  return shapes.slice(shapes.indexOf("<svg")).replace(/^<svg([^>]*)>/, (_, attributes) => {
    const fill = plain ? ' fill="currentColor"' : "";
    return `<svg${fill}${attributes}><title>${escaped(title)}</title>${head}`;
  });
}

/** What each node and each cluster is called, and where it stands in the drawing. */
export function parts({ svg, graph }: Drawn): (Omit<PictureArea, "ranges"> & { name: string })[] {
  // A drawing that lies on its side has none.
  const moved = /scale\((\S+) \S+\) rotate\(0\) translate\((\S+) (\S+)\)/.exec(svg);
  const [scale = 1, left = 0, top = 0] = (moved ?? []).slice(1).map(Number);
  const numbers = (list = "") => list.split(",").map(Number);
  return (moved ? (graph.objects ?? []) : []).flatMap(
    ({ name, label, tooltip, style = "", pos, width, height, bb }) => {
      if (!(pos || bb) || /\binvis\b/.test(style)) return [];
      const [x = 0, y = 0] = numbers(pos);
      const [w, h] = [36 * Number(width), 36 * Number(height)];
      const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = bb ? numbers(bb) : [x - w, y - h, x + w, y + h];
      return {
        name,
        box: [scale * (x1 + left), scale * (top - y2), scale * (x2 - x1), scale * (y2 - y1)],
        label: `${name}${own(label)}${own(tooltip)}` || "a node",
      };
    },
  );
}

/** The label or the tooltip of a node or an edge, where it is not the name; `\n`, `\l` and `\r` end a line of it. */
const own = (text: string | undefined) =>
  text?.trim() && text !== "\\N" ? `: ${text.replace(/\\[nlr]/g, " ").trim()}` : "";

/** The graph for whoever does not see it: a title, then its groups, labels and edges a line each. */
export function inWords(graph: Graph): { title: string; text: string } {
  const { directed, label, objects = [], edges = [], _subgraph_cnt: groups } = graph;
  const nodes = objects.slice(groups);
  const name = (id: number) => objects[id]?.name ?? "";
  const kind = directed ? "a directed graph" : "an undirected graph";
  const size = `${count(nodes.length, "node")} and ${count(edges.length, "edge")}`;
  const title = `${label ? `${label.slice(0, 150)}, ${kind}` : `A${kind.slice(1)}`} with ${size}`;
  const lines = [
    ...objects
      .slice(0, groups)
      .filter(({ name }) => name.startsWith("cluster"))
      .map(
        ({ name, label, nodes = [] }) =>
          `${label || name}: ${nodes.map((id) => objects[id]?.name).join(", ")}`,
      ),
    ...nodes
      .filter(({ label, tooltip }) => own(label) || own(tooltip))
      .map(({ name, label, tooltip }) => `${name}${own(label)}${own(tooltip)}`),
    ...edges.map(
      ({ tail, head, label }) =>
        `${name(tail)} ${directed ? "->" : "--"} ${name(head)}${own(label)}`,
    ),
  ];
  return { title, text: described(title, lines) };
}
