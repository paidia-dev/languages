/**
 * SGF, the Smart Game Format, read by @sabaki/sgf. Its parser gives a tree of nodes without their
 * places and passes over most mistakes. So the tokens go to it through `tokens`, which keeps the
 * places and says what is wrong: a bracket without its other half, a sign that SGF has not. Reading
 * ends at such a sign, and what stands before it is still a game.
 */
import GoBoard, { type Sign, type Vertex } from "@sabaki/go-board";
import {
  parseCompressedVertices,
  parseTokens,
  type SgfNode,
  type Token,
  tokenizeIter,
  unescapeString,
} from "@sabaki/sgf";
import { shortened } from "../show.ts";
import {
  colour,
  type Game,
  type Hint,
  type Node,
  nameOf,
  type Problem,
  play,
  type Reading,
  type Shape,
  type Span,
  said,
  start,
  type View,
} from "./game.ts";
import { PROPERTIES } from "./properties.ts";

/** A value in its brackets; its hint's place begins at the property's name. */
interface Value extends Hint {
  value: string;
}

const SHAPES: Record<string, Shape> = {
  TR: "triangle",
  SQ: "square",
  CR: "circle",
  MA: "cross",
  TB: "black",
  TW: "white",
};

/** How deep variations may lie in each other: the parser calls itself for each. */
const MAX_DEPTH = 1000;
/** The characters of the points that a hint names: `AB[aa:ss]` is the whole board. */
const MAX_POINTS = 200;

export function readSgf(text: string): Reading {
  const problems: Problem[] = [];
  const hints: Value[] = [];
  /** Where each node is, by the offset it begins at. */
  const spans = new Map<number, Span>();
  let last = 0;
  /** The brackets that are open, and where the games end. */
  const open: number[] = [];
  const ends: number[] = [];
  let broken = false;

  function* tokens(): Iterable<Token> {
    let node: Span | undefined;
    /** The last property, and whether it still waits for a value. */
    let property: Token | undefined;
    let waits = false;
    for (const token of tokenizeIter(text)) {
      const { type, value, pos: from } = token;
      const place = { from, to: from + value.length };
      if (type === "invalid") {
        const message =
          value === "[" ? "This [ has no ] that closes it." : `SGF has no ${value} here.`;
        problems.push({ ...place, message });
        broken = true;
        return;
      }
      if (open.length === 0 && value !== "(" && value !== ")") {
        problems.push({ ...place, message: "A game begins with (; and ends with a )." });
        broken = true;
        return;
      }
      if (waits && property && type !== "c_value_type") {
        const { pos, value: name } = property;
        const message = `${name} needs a value in brackets after it: ${name}[ ].`;
        problems.push({ from: pos, to: pos + name.length, message });
      }
      waits = type === "prop_ident";
      if (type === "parenthesis") {
        node = undefined;
        if (value === "(") {
          if (open.length === MAX_DEPTH) {
            const message = `Variations are read to a depth of ${MAX_DEPTH}.`;
            problems.push({ ...place, message });
            broken = true;
            open.length = 0;
            return;
          }
          open.push(from);
        } else if (open.pop() === undefined) {
          problems.push({ ...place, message: "This ) closes nothing." });
          continue;
        } else if (open.length === 0) ends.push(place.to);
      } else if (!node || type === "semicolon") {
        node = place;
        spans.set(from, node);
        last = from;
      } else node.to = place.to;

      if (type !== "c_value_type") {
        property = token;
        yield token;
        continue;
      }
      // The parser is given the value's number, by which its place is found again.
      yield { ...token, value: `[${hints.length}]` };
      const name = property?.value.replace(/[a-z]/g, "") ?? "";
      const means = PROPERTIES[name];
      hints.push({
        from: property?.pos ?? from,
        to: place.to,
        value: unescapeString(value.slice(1, -1)),
        text: means ? `**${name}**: ${means}` : "",
      });
    }
  }

  const valuesOf = (data: SgfNode["data"], name: string) =>
    (data[name] ?? []).flatMap((i) => hints[Number(i)] ?? []);

  /** The points that a value, or a part of it, names; one off the board is a problem. */
  function pointsOf(value: Value, { board }: Node, view: View, part = value.value): Vertex[] {
    const points = parseCompressedVertices(part.trim());
    const on = points.filter((point) => board.has(point));
    if (on.length < points.length)
      problems.push({
        ...value,
        message: `[${part}] is no point of this board. A point is two letters, the column from the left and the row from the top: [aa] is the corner at the top left.`,
      });
    value.text += `\n\n${shortened(on.map((at) => nameOf(view, at)).join(", "), MAX_POINTS)}`;
    return on;
  }

  function nodeOf(data: SgfNode["data"], parent: Node, view: View, numbered: boolean): Node {
    const node: Node = { ...parent, plays: false, marks: [], lines: [] };
    for (const [name, sign] of [["AB", 1] as const, ["AW", -1] as const, ["AE", 0] as const])
      for (const value of valuesOf(data, name)) {
        if (node.board === parent.board) node.board = parent.board.clone();
        for (const at of pointsOf(value, node, view)) node.board.set(at, sign);
        delete node.move;
      }
    for (const [name, sign] of [["B", 1] as const, ["W", -1] as const]) {
      const [value] = valuesOf(data, name);
      if (!value) continue;
      const means = value.text;
      // `tt' is a pass on a board of at most 19 lines, as older files write it.
      const pass = !value.value.trim() || (value.value === "tt" && !node.board.has([19, 19]));
      const [at] = pass ? [] : pointsOf(value, node, view);
      if (!pass && !at) continue;
      node.count++;
      const twice = node.move?.sign === sign && {
        message: `${colour(sign)} plays twice in a row. A pass is written ${sign > 0 ? "W" : "B"}[].`,
        warning: true,
      };
      const doubt = play(node, sign, at, view) ?? twice;
      if (doubt && !("KO" in data)) problems.push({ ...value, ...doubt });
      if (at && numbered) node.numbers = new Map(node.numbers).set(`${at}`, `${node.count}`);
      value.text = `${means}\n\n${said(node, view)}.`;
    }
    for (const [name, shape] of Object.entries(SHAPES))
      for (const value of valuesOf(data, name))
        for (const at of pointsOf(value, node, view)) node.marks.push({ at, shape });
    for (const value of valuesOf(data, "LB")) {
      const [point, ...label] = value.value.split(":");
      for (const at of pointsOf(value, node, view, point))
        node.marks.push({ at, label: label.join(":") });
    }
    for (const name of ["AR", "LN"])
      for (const value of valuesOf(data, name)) {
        const ends = value.value.split(":").map((point) => pointsOf(value, node, view, point)[0]);
        if (ends[0] && ends[1])
          node.lines.push({ from: ends[0], to: ends[1], arrow: name === "AR" });
      }
    node.comment = ["N", "C"]
      .flatMap((name) => valuesOf(data, name).map(({ value }) => value.trim()))
      .join("\n");
    return node;
  }

  /** Whose turn it is by `PL`, else by the move that follows. */
  function turnOf({ data, children }: SgfNode): Sign | undefined {
    const next = children[0]?.data ?? {};
    const says = valuesOf(data, "PL")[0]?.value ?? ["B", "W"].find((name) => name in next) ?? "";
    return ({ b: 1, w: -1 } as const)[says.trim().charAt(0).toLowerCase()];
  }

  function gameOf(root: SgfNode, name: string): Game {
    const [size] = valuesOf(root.data, "SZ");
    let [width = 19, height = width] = size?.value.split(":").map(Number) ?? [];
    if (size && ![width, height].every((n) => Number.isInteger(n) && n >= 1 && n <= 52)) {
      problems.push({ ...size, message: "A board has 1 to 52 lines, as in SZ[19]." });
      width = height = 19;
    }
    const board = GoBoard.fromDimensions(width, height);
    const view: View = {
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      // The library's names leave out the I, which looks like a 1, and end at Z.
      columns: Array.from({ length: width }, (_, x) =>
        board.stringifyVertex([x, 0]).replace(/\d+/, ""),
      ),
      rows: Array.from({ length: height }, (_, y) => `${height - y}`),
      stars: board.getHandicapPlacement(Math.min(width, height) < 19 ? 5 : 9),
    };

    const nodes: Node[] = [];
    let variations = 0;
    const todo = [{ raw: root, parent: start(board, name), main: true }];
    for (let next = todo.pop(); next; next = todo.pop()) {
      const { raw, parent, main } = next;
      // White stones are put on the board for a problem, whose moves have numbers, as in books.
      const node = nodeOf(raw.data, parent, view, "AW" in root.data);
      node.next = turnOf(raw);
      Object.assign(node, spans.get(raw.id ?? -1));
      if (!main) node.line = [name, `Variation ${++variations}`].filter(Boolean).join(", ");
      nodes.push(node);
      const after = raw.children.map((raw, i) => ({ raw, parent: node, main: i === 0 }));
      todo.push(...after.reverse());
    }
    const [{ from }] = nodes as [Node];
    const end = ends.find((end) => end > from) ?? Number.POSITIVE_INFINITY;
    return {
      view,
      nodes,
      whole: nodes.findLast((node) => node.line === name) as Node,
      at: (offset) => (offset < end ? nodes.findLast((node) => node.from < offset) : undefined),
    };
  }

  // The parser asks for a node's id as soon as it has read the node's first token.
  const roots = parseTokens(tokens(), { getId: () => last });
  for (const from of open)
    problems.push({ from, to: from + 1, message: "This ( has no ) that closes it." });
  const games = roots.map((root, i) => gameOf(root, roots.length > 1 ? `Game ${i + 1}` : ""));
  return { games, problems, hints, broken };
}
