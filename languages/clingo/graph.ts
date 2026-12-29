/**
 * An answer set as a graph, from the atoms that clingraph draws: `node(X)`, `edge((X,Y))` and `attr(edge,(X,Y),label,L)`,
 * and from the `edge(X,Y)` of many other programs. The page lays it out and has its own colours: a colour is a word
 * here, and what is bold, filled or has a thick line stands out.
 */
import type { Item } from "@paidia/protocol";
import { count, note, shortened } from "../show.ts";
import { readAtom } from "./atoms.ts";

/** Characters in a line of a label, which is about what a telephone shows. */
const MAX_LABEL = 40;
/** Nodes and edges together: a page draws no more. */
const MAX_PARTS = 5000;

interface Look {
  label?: string;
  strong?: boolean;
}

/** The parts of a tuple, `(X,Y)`; none of any other term. */
const partsOf = (term: string) => (term.startsWith("(") ? readAtom(`t${term}`).args : []);

/** A term as a reader reads it: a string without its quotes. */
const textOf = (term: string) =>
  term.startsWith('"')
    ? term.slice(1, -1).replace(/\\(.)/g, (_, c: string) => (c === "n" ? "\n" : c))
    : term;

/** Where all are filled, as for a colour each, none stands out. */
const standing = <T extends Look>(all: T[]): T[] =>
  all.every(({ strong }) => strong) ? all.map(({ strong: _, ...one }) => one as T) : all;

/** The graph of an answer set, or nothing if it has no node and no edge. */
export function graph(atoms: readonly string[]): Item | undefined {
  const nodes = new Set<string>();
  const ends = new Map<string, [from: string, to: string]>();
  const attributes = new Map<string, string>();
  for (const { signature, args } of atoms.map(readAtom)) {
    const [first = "", second = "", name, value = ""] = args;
    // What clingraph has as a second argument is the name of a graph.
    if (/^node\/[12]$/.test(signature)) nodes.add(first);
    else if (/^edge\/[12]$/.test(signature)) {
      const [from, to] = partsOf(first);
      if (from && to && !second.startsWith("(")) ends.set(first, [from, to]);
      else if (second) ends.set(`(${first},${second})`, [first, second]);
    } else if (signature === "attr/4") attributes.set(`${first} ${second} ${name}`, textOf(value));
  }
  const look = (what: string, id: string, otherwise: string): Look => {
    const of = (name: string) => attributes.get(`${what} ${id} ${name}`) ?? "";
    const colours = [...new Set([of("color"), of("fillcolor")])].filter(Boolean).join(", ");
    const words = [of("label") || otherwise, colours && `(${colours})`].filter(Boolean).join(" ");
    const lines = words.split("\n").map((line) => shortened(line, MAX_LABEL));
    const strong = /bold|filled/.test(of("style")) || Number(of("penwidth")) > 1;
    return { ...(words && { label: lines.join("\n") }), ...(strong && { strong }) };
  };
  // Graphviz's own way to ask an undirected graph for arrows.
  const directed = [...attributes].some(
    ([key, value]) => key.endsWith(" dir") && value === "forward",
  );
  const edges = new Map<string, Look & { from: string; to: string }>();
  for (const [id, [from, to]] of ends) {
    nodes.add(from).add(to);
    // Many a program has each edge in both ways.
    const twin = directed ? undefined : edges.get(`(${to},${from})`);
    if (twin) Object.assign(twin, look("edge", id, ""));
    else edges.set(id, { from, to, ...look("edge", id, "") });
  }
  if (nodes.size === 0) return undefined;
  if (nodes.size + edges.size > MAX_PARTS)
    return note(
      `Too large to draw: ${count(nodes.size, "node")} and ${count(edges.size, "edge")}.`,
    );
  return {
    kind: "application/vnd.playground.graph+json",
    data: {
      layout: "layered",
      ...(!directed && { directed }),
      nodes: standing([...nodes].map((id) => ({ id, ...look("node", id, textOf(id) || id) }))),
      edges: standing([...edges.values()]),
    },
  };
}
