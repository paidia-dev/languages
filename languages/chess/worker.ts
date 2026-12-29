/**
 * The worker of the chess package: the language server and the outputs. Both read the text once
 * (game.ts), and nothing in it can run without an end, so one worker does.
 *
 * `position` follows the cursor. A run asks for it too, and so does a page whose results are made at its
 * build: with no cursor, or with one at the very start as in an editor that nobody has touched, it shows
 * how the first game ends.
 */
import { type Item, MAX_TRACE_STEPS, offsetAt, positionAt } from "@paidia/protocol";
import {
  type Diagnostic,
  type Position,
  type ProduceContext,
  serve,
  traceItem,
} from "@paidia/worker";
import { Chess } from "chess.js";
import { MAX_ROWS, note, rowsOf } from "../show.ts";
import { draw } from "./board.ts";
import { type Game, type Place, type Reading, read } from "./game.ts";
import { boardInWords, inWords, meaning, turn } from "./words.ts";

declare const __CHESS_VERSION__: string;

let newest: { text: string; reading: Reading } | undefined;
/** What a text holds. The editor and the outputs ask for one text many times. */
function reading(text: string): Reading {
  if (newest?.text !== text) newest = { text, reading: read(text) };
  return newest.reading;
}

const diagnostics = ({ faults }: Reading): Diagnostic[] =>
  faults.map(({ fix: _, ...said }) => said);

/** `Black's knight goes from g8 to f6. A blunder.` */
const story = ({ move, fen, state, signs }: Place): string =>
  [
    move ? inWords(move) : fen ? turn(new Chess(fen)) : "The text gives no position.",
    ...[state, ...signs],
  ]
    .filter(Boolean)
    .join(" ");

/** A position as the reader sees it: the board, then the move in words and its comments. */
function shown({ tags }: Game, place: Place): Item[] {
  const { title, fen, range, comments } = place;
  const said = [`${title}: ${story(place)}`, ...comments].join("\n");
  const items = [note(said)];
  if (!fen) return items;
  const words = `${title}: ${boardInWords(new Chess(fen))}`;
  const board = draw(place, words, { turned: tags["Orientation"] === "black" });
  const source = range ? { source: range } : {};
  return [{ kind: "image/svg+xml", data: board, text: words, ...source }, ...items];
}

/** An output's items, after them the errors if there are any. */
function answer({ document }: ProduceContext, items: Item[]) {
  const found = diagnostics(reading(document.text));
  const failed = found.some((d) => d.severity === 1);
  if (failed) items.push({ kind: "application/vnd.playground.diagnostics+json", data: found });
  return { status: failed ? ("error" as const) : ("ok" as const), items };
}

serve({
  name: "chess",
  version: __CHESS_VERSION__,
  capabilities: {
    codeActionProvider: { codeActionKinds: ["quickfix"] },
    inlayHintProvider: true,
  },
  diagnose: ({ text }) => diagnostics(reading(text)),
  hover: ({ text }, position) => {
    const { tokens } = reading(text);
    const at = offsetAt(text, position);
    const token = tokens.find((t) => t.start <= at && at < t.end);
    if (token?.type === "sign") return meaning(token.value) ?? null;
    if (!token?.place) return null;
    return `**${token.place.title}** ${story(token.place)}`;
  },
  /** The legal moves in the place of the word at the cursor. */
  completion: ({ text }, position) => {
    const { tokens, before, range } = reading(text);
    const end = offsetAt(text, position);
    const token = tokens.find((t) => t.start < end && end <= t.end);
    // A number's dot comes first: a move right after its digits would read as one word with them.
    if (
      token?.type === "number"
        ? /\d$/.test(text.slice(token.start, end))
        : token && token.type !== "move"
    )
      return [];
    const start = token?.type === "move" ? token.start : end;
    const fen = before(start);
    return (fen ? new Chess(fen).moves({ verbose: true }) : []).map((move) => ({
      label: move.san,
      kind: 12,
      detail: inWords(move),
      textEdit: { range: range({ start, end }), newText: move.san },
    }));
  },
  requests: {
    "textDocument/inlayHint": ({ range }, _signal, document) => {
      if (!document) return null;
      const { text } = document;
      const [from, to] = [offsetAt(text, range.start), offsetAt(text, range.end)];
      return reading(text)
        .numbers.filter(({ at }) => from <= at && at <= to)
        .map(({ at, label }) => ({ position: positionAt(text, at), label, paddingRight: true }));
    },
    /** Writes a move as standard notation does (a missing `+`, `O-O` for `0-0`), or the right number. */
    "textDocument/codeAction": ({ range }, _signal, document) => {
      if (!document) return null;
      const { text } = document;
      const offset = (position: Position) => offsetAt(text, position);
      return reading(text)
        .faults.filter((f) => f.fix && offset(f.range.start) <= offset(range.end))
        .filter((f) => offset(range.start) <= offset(f.range.end))
        .map(({ fix = "", range }) => ({
          title: `Write ${fix}`,
          kind: "quickfix",
          edit: { changes: { [document.uri]: [{ range, newText: fix }] } },
        }));
    },
  },
  sideBySide: ["position", "game", "moves"],
  produce: {
    position: (ctx) => {
      const { text } = ctx.document;
      const { games, at } = reading(text);
      const cursor = ctx.range ? offsetAt(text, ctx.range.start) : 0;
      const first = games[0] as Game;
      const { game, place } =
        cursor > ctx.document.codeStart
          ? at(cursor)
          : { game: first, place: first.lines[0]?.at(-1) as Place };
      return answer(ctx, shown(game, place));
    },
    game: (ctx) => {
      const places = reading(ctx.document.text).games.flatMap((game) =>
        game.lines.flat().map((place) => ({ game, place })),
      );
      const steps = places.slice(0, MAX_TRACE_STEPS).map(({ game, place }) => ({
        title: place.title,
        ...(place.range ? { range: place.range } : {}),
        items: shown(game, place),
      }));
      return answer(ctx, [traceItem(steps, places.length > steps.length)]);
    },
    moves: (ctx) => {
      const places = reading(ctx.document.text)
        .games.flatMap(({ lines }) => lines.flat())
        .filter((place) => place.move);
      if (places.length === 0) return answer(ctx, [note("There is no move yet.")]);
      const first = places.slice(0, MAX_ROWS);
      const table = {
        columns: ["Move", "In words", "Comment"],
        rows: first.map((place) => [place.title, story(place), place.comments.join(" ")]),
        ranges: first.map((place) => place.range ?? null),
      };
      return answer(ctx, [
        { kind: "application/vnd.playground.table+json", data: table },
        ...rowsOf(first.length, places.length, false).map((said) => note(said)),
      ]);
    },
  },
});
