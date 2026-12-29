/**
 * The diagrams of Sensei's Library, whose lines begin with `$$`, read by slf-parser. It gives the
 * points without their places in the text, which are found here again. The numbered stones are moves:
 * each is a position of its own.
 */
import GoBoard, { type Sign, type Vertex } from "@sabaki/go-board";
import { type Cell, type Diagram, toBoard } from "slf-parser";
import {
  type Game,
  type Hint,
  type Node,
  type Problem,
  play,
  type Reading,
  said,
  start,
  type View,
} from "./game.ts";

interface Line {
  /** Where its text begins, without the indentation. */
  from: number;
  text: string;
}

const COLOURS: Partial<Record<Cell["type"], Sign>> = { black: 1, white: -1 };
/** What the parser expects in a row, in the words of who writes a diagram. */
const WORDS: Record<string, string> = {
  cell: "a point (. , X O, a number or a letter)",
  "vertical border": "the edge |",
  "new line": "the end of the line",
};

export function readDiagram(text: string): Reading {
  const problems: Problem[] = [];
  const hints: Hint[] = [];
  const games: Game[] = [];
  let broken = false;

  // Lines without `$$' stand between diagrams.
  const blocks: Line[][] = [[]];
  let from = 0;
  for (const row of text.split("\n")) {
    const line = { from: from + row.search(/\S|$/), text: row.trim() };
    from += row.length + 1;
    if (line.text.startsWith("$$")) blocks.at(-1)?.push(line);
    else blocks.push([]);
  }
  for (const lines of blocks) {
    if (lines.length === 0) continue;
    try {
      games.push(gameOf(toBoard(lines.map((line) => line.text).join("\n")), lines));
    } catch (error) {
      broken = true;
      problems.push(problemOf(error, lines));
    }
  }
  return { games, problems, hints, broken };

  function gameOf(diagram: Diagram, lines: Line[]): Game {
    const { cells, borders, axes } = diagram;
    const [height, width] = [cells.length, cells[0]?.length ?? 0];
    // The board goes on past a side without an edge: a line more there gives the stones their liberties.
    const [left, top] = [borders.west ? 0 : 1, borders.north ? 0 : 1];
    const [right, bottom] = [left + width, top + height];
    const board = GoBoard.fromDimensions(
      right + (borders.east ? 0 : 1),
      bottom + (borders.south ? 0 : 1),
    );
    const view: View = {
      left,
      top,
      right,
      bottom,
      stars: [],
      columns: [...(left ? [""] : []), ...(axes?.x.labels ?? "")],
      rows: [...(top ? [""] : []), ...(axes?.y.labels.map(String) ?? [])],
    };
    const first = start(board);
    first.comment = diagram.title ?? "";
    // As it is written, all stones and numbers at once; marks and lines are the same in both.
    const whole = { ...first, board: board.clone(), numbers: new Map<string, string>() };
    first.lines.push(
      ...(diagram.lines ?? []).map(({ type, start, end }) => ({
        from: [left + start.col, top + start.row] as Vertex,
        to: [left + end.col, top + end.row] as Vertex,
        arrow: type === "arrow",
      })),
    );

    const whiteBegins = lines[0]?.text.startsWith("$$W") ?? false;
    const rows = lines.filter(({ text }, i) => i > 0 && !/^\$\$\s*([-|+]{2}|[[{])/.test(text));
    const moves: { sign: Sign; at: Vertex; label: string; order: number; from: number }[] = [];
    for (const [y, row] of cells.entries()) {
      const { from = 0, text = "" } = rows[y] ?? {};
      const signs = [...text.matchAll(/[\w.,#@]/g)];
      for (const [x, { type, mark, label }] of row.entries()) {
        const at: Vertex = [left + x, top + y];
        const { 0: written = "", index = 0 } = signs[x] ?? {};
        const order = /\d/.test(written) ? Number(written) || 10 : 0;
        // The header's colour has the first move, also where that is number 20 (`$$Wm20`): the parser
        // goes by the number that is shown.
        const isWhite = (order % 2 === 1) === whiteBegins;
        const sign = order ? (isWhite ? -1 : 1) : COLOURS[type];
        if (sign) whole.board.set(at, sign);
        if (sign && order && label) {
          whole.numbers.set(`${at}`, label);
          moves.push({ sign, at, label, order, from: from + index });
          continue;
        }
        if (sign) board.set(at, sign);
        if (type === "star") view.stars.push(at);
        if (type === "empty") first.marks.push({ at, shape: "gap" });
        if (mark) first.marks.push({ at, shape: mark });
        if (label) first.marks.push({ at, label });
      }
    }

    const nodes: Node[] = [{ ...first, from: lines[0]?.from ?? 0, to: lines[0]?.from ?? 0 }];
    for (const { sign, at, label, from } of moves.sort((a, b) => a.order - b.order)) {
      const last = nodes.at(-1) as Node;
      const node = {
        ...last,
        count: Number(label),
        next: undefined,
        comment: "",
        from,
        to: from + 1,
      };
      const doubt = play(node, sign, at, view);
      if (doubt) problems.push({ from, to: from + 1, ...doubt });
      node.numbers = new Map(node.numbers).set(`${at}`, label);
      hints.push({ from, to: from + 1, text: `${said(node, view)}.` });
      last.next = sign;
      nodes.push(node);
    }
    return {
      view,
      nodes,
      whole,
      at: (offset) => nodes.find((node) => node.from <= offset && offset <= node.to && node.plays),
    };
  }
}

/** Where the parser stopped: it says `<offset>: Expected …`, or what is wrong with the whole. */
function problemOf(error: unknown, lines: Line[]): Problem {
  const said = error instanceof Error ? error.message : String(error);
  const [, offset, expected = ""] = /^(\d+): Expected (.*)$/s.exec(said) ?? [];
  const first = lines[0] as Line;
  const whole = { from: first.from, to: first.from + first.text.length };
  if (offset === undefined) return { ...whole, message: `${said}.` };

  let left = Number(offset);
  let line = first;
  for (line of lines) {
    if (left <= line.text.length) break;
    left -= line.text.length + 1;
  }
  if (line === first)
    return {
      ...whole,
      message: "The first line of a diagram is $$, with a title if you like. The rows follow it.",
    };
  // At the end of a line its last sign is underlined.
  const from = line.from + Math.min(left, line.text.length - 1);
  const word =
    expected
      .split(", ")
      .at(-1)
      ?.replace(/^'(.*)'$/, "$1") ?? "";
  const message = WORDS[word]
    ? `Here ${WORDS[word]} should stand: every row of a diagram has as many points as the first.`
    : `Here ${word} should stand.`;
  return { from, to: from + 1, message };
}
