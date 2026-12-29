/**
 * The worker of the Go package. The language server says what is wrong with the text or doubtful
 * about a move, and what the pointer is on. Of the outputs, `position` draws the board that the text
 * before the cursor leads to, `game` every position under a slider, and `moves` is a table.
 */
import { type Item, MAX_TRACE_STEPS, offsetAt, positionAt, type Range } from "@paidia/protocol";
import { type ProduceContext, type Produced, serve, traceItem } from "@paidia/worker";
import { stringifyVertex } from "@sabaki/sgf";
import { MAX_ROWS, note, rowsOf } from "../show.ts";
import { caption, draw, inText, state } from "./board.ts";
import { readDiagram } from "./diagram.ts";
import {
  colour,
  type Node,
  nameOf,
  type Problem,
  type Reading,
  type Span,
  said,
  type View,
} from "./game.ts";
import { PROPERTIES } from "./properties.ts";
import { readSgf } from "./sgf.ts";

declare const __GO_GAME_VERSION__: string;

/** The columns of the moves. */
const ALL = ["Line", "Move", "Player", "Point", "SGF", "Takes", "Comment"] as const;

/** Whether a text is diagrams; a comment in SGF may quote one. */
const isDiagram = (text: string) => !/^\s*\(/.test(text) && /^[ \t]*\$\$/m.test(text);
let latest: { text: string; reading: Reading } | undefined;
/** The text as games. The editor and the outputs ask for the same one again and again. */
function read(text: string): Reading {
  if (latest?.text !== text)
    latest = { text, reading: isDiagram(text) ? readDiagram(text) : readSgf(text) };
  return latest.reading;
}

const rangeOf = (text: string, { from, to }: Span): Range => ({
  start: positionAt(text, from),
  end: positionAt(text, to),
});
const diagnosticsOf = (text: string, problems: Problem[]) =>
  problems.map((problem) => ({
    range: rangeOf(text, problem),
    severity: problem.warning ? (2 as const) : (1 as const),
    message: problem.message,
  }));

/** The board of a position with words below it, and the comment on it. */
function shown(node: Node, view: View, words: string, text?: string): Item[] {
  const below = [words, node.comment].filter(Boolean).join("\n\n");
  return [
    { kind: "image/svg+xml", data: draw(node, view), ...(text !== undefined && { text }) },
    ...(below ? [note(below)] : []),
  ];
}

/** An output: its items, and what is wrong where the text could not be read to its end. */
const output =
  (items: (reading: Reading, context: ProduceContext) => Item[]) =>
  (context: ProduceContext): Produced => {
    const { text } = context.document;
    const reading = read(text);
    const found = items(reading, context);
    if (!reading.broken) return { status: "ok", items: found };
    const data = diagnosticsOf(text, reading.problems);
    return {
      status: "error",
      items: [...found, { kind: "application/vnd.playground.diagnostics+json", data }],
    };
  };

serve({
  name: "go-game",
  version: __GO_GAME_VERSION__,
  capabilities: { completionProvider: { triggerCharacters: [";"] } },
  diagnose: ({ text }) => diagnosticsOf(text, read(text).problems),
  hover({ text }, position) {
    const at = offsetAt(text, position);
    return read(text).hints.find(({ from, to }) => from <= at && at < to)?.text || null;
  },
  completion({ text }, position) {
    const at = offsetAt(text, position);
    if (isDiagram(text) || read(text).hints.some(({ from, to }) => from < at && at < to)) return [];
    return Object.entries(PROPERTIES).map(([label, detail]) => ({ label, detail }));
  },
  sideBySide: ["position", "game", "moves"],
  produce: {
    position: output(({ games }, { document: { text }, range }) => {
      const at = range ? offsetAt(text, range.end) : 0;
      const game = games.findLast(({ nodes }) => (nodes[0]?.from ?? 0) < at) ?? games[0];
      if (!game) return [];
      const node = game.at(at) ?? game.whole;
      return shown(node, game.view, caption(node, game.view), inText(node, game.view));
    }),
    game: output(({ games }, { document: { text } }) => {
      const all = games.flatMap(({ nodes, view }) => nodes.map((node) => ({ node, view })));
      const steps = all.slice(0, MAX_TRACE_STEPS).map(({ node, view }) => {
        const move = node.plays ? said(node, view) : node.count ? "Position" : "Start";
        const title = node.line ? `${node.line}: ${move}` : move;
        return { title, range: rangeOf(text, node), items: shown(node, view, state(node)) };
      });
      return steps.length ? [traceItem(steps, all.length > steps.length)] : [];
    }),
    moves: output(({ games }, { document: { text } }) => {
      const plays = games.flatMap(({ nodes, view }) =>
        nodes.flatMap((node) => (node.plays && node.move ? [{ ...node, view, ...node.move }] : [])),
      );
      if (plays.length === 0) return [];
      const first = plays.slice(0, MAX_ROWS);
      const cells = first.map(({ line, count, sign, at, view, taken, comment }) => ({
        Line: line,
        Move: count,
        Player: colour(sign),
        Point: at ? nameOf(view, at) : "pass",
        SGF: at && !isDiagram(text) ? stringifyVertex(at) : "",
        Takes: taken || null,
        Comment: comment,
      }));
      // A column that says something of no move is left out.
      const columns = ALL.filter((name) => cells.some((row) => row[name]));
      const rows = cells.map((row) => columns.map((name) => row[name]));
      const ranges = first.map((node) => rangeOf(text, node));
      return [
        { kind: "application/vnd.playground.table+json", data: { columns, rows, ranges } },
        ...rowsOf(rows.length, plays.length, false).map((said) => note(said)),
      ];
    }),
  },
});
