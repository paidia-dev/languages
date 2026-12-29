/**
 * Reads a chess text: games in PGN (portable game notation) or positions in FEN. doken cuts it into
 * tokens, whose places it knows, and chess.js plays the moves and judges them. What is wrong is told at
 * its token, and ends its line of play there; the other lines and games are read on.
 */
import { Chess, type Move } from "chess.js";
import { positionAt, type Range } from "@paidia/protocol";
import type { Diagnostic } from "@paidia/worker";
import { createTokenizer, regexRule } from "doken";
import { glyph, meaning, stateOf, whyNot } from "./words.ts";

/** Squares that a comment marks, and arrows, which have a second square: `[%csl Rf7][%cal Gc4f7]`. */
export interface Mark {
  color: string;
  from: string;
  to?: string;
}
interface Noted {
  comments: string[];
  marks: Mark[];
}
/** A position of a game: where it starts, or after a move. */
export interface Place extends Noted {
  /** `Start`, `3... Nf6??` or `Variation 3... g6`, after `Game 2, ` where there are several. */
  title: string;
  /** Empty where the text gives a position that is none. */
  fen: string;
  move?: Move;
  /** The move's place in the text. */
  range?: Range;
  /** What stateOf() says. */
  state: string;
  signs: string[];
}
export interface Game {
  tags: Record<string, string>;
  /** The main line, which begins with the start, then each variation as the text opens it. */
  lines: Place[][];
}
export interface Token {
  type: string | null;
  value: string;
  start: number;
  end: number;
  /** Of a move that was played: where it led. */
  place?: Place;
}
export interface Reading {
  tokens: Token[];
  games: Game[];
  /** `fix`: the text that mends it, where that is certain. */
  faults: (Diagnostic & { fix?: string })[];
  /** The numbers that the text leaves out, each at its move: White's, and Black's where standard notation has one. */
  numbers: { at: number; label: string }[];
  range(token: Pick<Token, "start" | "end">): Range;
  /** The position that a cursor at `offset` is about: after the last move that begins before it. */
  at(offset: number): { game: Game; place: Place };
  /** The position, as FEN, that a move written at `offset` is played in; undefined after an error. */
  before(offset: number): string | undefined;
}

const tokenize = createTokenizer({
  rules: [
    regexRule("_space", /\s+/y, { lineBreaks: true }),
    // A line that begins with % is for programs.
    regexRule("_line", /%.*/y, { condition: (m) => /(^|\n)$/.test(m.input.slice(0, m.index)) }),
    regexRule("_passing", /e\.p\./y),
    regexRule("tag", /\[\s*\w+\s+"(?:\\.|[^"\\\n])*"\s*\]/y),
    regexRule("half a tag", /\[[^\]\n]*\]?/y),
    regexRule("comment", /\{[^}]*\}|;.*/y, { lineBreaks: true }),
    regexRule("open comment", /\{[^}]*/y, { lineBreaks: true }),
    regexRule("fen", /(?:[1-8kqrbnp]+\/){2,}[1-8kqrbnp]+(?: +[wb](?: +[-\w]+){0,4})?/iy),
    regexRule("sign", /\$\d+|[!?]{1,2}/y),
    regexRule("(", /\(/y),
    regexRule(")", /\)/y),
    regexRule("result", /(?:1-0|0-1|1\/2-1\/2|\*)(?![-\w])/y),
    regexRule("number", /\d+(?:(?: *[.…])+|(?=\s|$))/y),
    regexRule("move", /[^\s{}()[\];$!?]+/y),
  ],
});

/** A line of play that is being read. */
interface Line {
  chess: Chess;
  places: Place[];
  /** What a comment or a sign is about: the last place, or in a new variation the move to come. */
  noted: Noted;
  /** It had a move or a position that is none, so chess.js cannot play on. */
  lost: boolean;
  opened?: Token;
}

const nothing = (): Noted => ({ comments: [], marks: [] });

/** The words of a comment, and what its commands mark. Those for other programs, a clock's say, are left out. */
function noteOf(text: string): Noted {
  const inner = text.startsWith("{") ? text.slice(1, -1) : text.slice(1);
  const marks = [...inner.matchAll(/\[%(?:csl|cal)\s+([^\]]*)\]/g)].flatMap(([, given = ""]) =>
    [...given.matchAll(/([A-Z])([a-h][1-8])([a-h][1-8])?/g)].map(
      ([, color = "", from = "", to]): Mark => ({ color, from, ...(to ? { to } : {}) }),
    ),
  );
  const said = inner
    .replace(/\[%[^\]]*\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return { comments: said ? [said] : [], marks };
}

export function read(text: string): Reading {
  const tokens: Token[] = [];
  for (const { type, value, pos, length } of tokenize(text))
    tokens.push({ type, value, start: pos, end: pos + length });
  const range: Reading["range"] = ({ start, end }) => ({
    start: positionAt(text, start),
    end: positionAt(text, end),
  });

  const games: Game[] = [];
  const faults: Reading["faults"] = [];
  const fault = (
    at: Pick<Token, "start" | "end">,
    message: string,
    severity: 1 | 2 | 3 = 1,
    fix?: string,
  ) =>
    faults.push({
      ...{ range: range(at), severity, source: "chess", message },
      ...(fix === undefined ? {} : { fix }),
    });
  const numbers: Reading["numbers"] = [];
  /** What at() and before() answer from: each holds from its offset on. */
  const seen: { from: number; game: Game; place: Place }[] = [];
  const played: { from: number; fen: string | undefined }[] = [];

  let game: Game;
  let line: Line;
  /** The lines that the open variations left. */
  let outer: Line[] = [];
  let number: Token | undefined;
  /** No move stands right before: Black's has a number too then, `1... e5`. */
  let apart = true;
  /** The game has moves or a position, and its result. */
  let begun = false;
  let over = false;

  const last = () => line.places.at(-1);
  /** The number of the move to come, `2.` or `2...`. */
  const nth = ({ chess }: Line) => `${chess.moveNumber()}${chess.turn() === "w" ? "." : "..."}`;
  const reached = (from: number) =>
    played.push({ from, fen: line.lost ? undefined : line.chess.fen() });
  /** The start of a game, in the usual position until a FEN gives another. */
  const begin = (from: number) => {
    const chess = new Chess();
    const start = { title: "Start", fen: chess.fen(), state: "", signs: [], ...nothing() };
    line = { chess, places: [start], noted: start, lost: false };
    game = { tags: {}, lines: [line.places] };
    games.push(game);
    seen.push({ from, game, place: start });
    outer = [];
    begun = over = false;
    apart = true;
    reached(from);
  };
  /** The end of a game: what the text left open, and who played it, said at its start. */
  const end = () => {
    for (const { opened } of [...outer, line])
      if (opened) fault(opened, "This variation has no closing parenthesis.");
    const { White, Black, Event, Date: day } = game.tags;
    const about = [White && Black && `${White} – ${Black}`, Event, day?.slice(0, 4)];
    const known = about.filter((word) => word && !word.startsWith("?")).join(", ");
    if (known) game.lines[0]?.[0]?.comments.unshift(known);
  };
  const setUp = (token: Token, fen: string) => {
    const start = line.places[0] as Place;
    try {
      line.chess = new Chess(fen);
      start.fen = line.chess.fen();
      start.state = stateOf(line.chess);
    } catch (error) {
      start.fen = "";
      line.lost = true;
      const why = String((error as Error).message).replace("Invalid FEN: ", "");
      fault(token, `This is no position in FEN: ${why}.`);
    }
    reached(token.end);
  };

  const reads: Record<string, (token: Token) => void> = {
    tag: (token) => {
      const [, name = "", value = ""] = /(\w+)\s+"(.*)"/.exec(token.value) ?? [];
      game.tags[name] = value.replace(/\\(.)/g, "$1");
      if (name === "FEN") setUp(token, value);
      if (name === "Variant" && !/^(standard|chess|from position)$/i.test(value))
        fault(token, "Only the rules of standard chess are known here.", 2);
    },
    "half a tag": (token) => fault(token, 'A tag is a name and a text in quotes: [White "Morphy"]'),
    fen: (token) => setUp(token, token.value),
    comment: ({ value }) => {
      // After an error it is about a move that nobody sees.
      if (line.lost) return;
      const { comments, marks } = noteOf(value);
      line.noted.comments.push(...comments);
      line.noted.marks.push(...marks);
    },
    "open comment": ({ start }) =>
      fault({ start, end: start + 1 }, "This comment has no closing brace."),
    sign: (token) => {
      const place = last();
      if (!place?.move || line.lost) return;
      place.title += glyph(token.value);
      place.signs.push(meaning(token.value) ?? "");
    },
    number: (token) => {
      number = token;
      const { chess, lost } = line;
      if (!lost && Number.parseInt(token.value, 10) !== chess.moveNumber())
        fault(token, `The next move is number ${chess.moveNumber()}.`, 2, nth(line));
    },
    "(": (token) => {
      const move = last()?.move;
      if (!move && !line.lost) fault(token, "A variation stands after the move that it replaces.");
      const chess = new Chess(move?.before);
      outer.push(line);
      line = { chess, places: [], noted: nothing(), lost: line.lost || !move, opened: token };
      game.lines.push(line.places);
      reached(token.end);
    },
    ")": (token) => {
      const left = outer.pop();
      if (!left) return void fault(token, "No variation is open here.");
      line = left;
      const place = last();
      if (place) seen.push({ from: token.end, game, place });
      reached(token.end);
    },
    result: (token) => {
      // In a variation it is that of a game which is quoted there.
      if (outer.length > 0) return;
      const { chess, lost } = line;
      const mate = chess.turn() === "w" ? "0-1" : "1-0";
      const { Result } = game.tags;
      if (!lost && chess.isCheckmate() && token.value !== mate)
        fault(token, `The result is ${mate}. ${stateOf(chess)}`, 2);
      else if (Result && Result !== token.value) fault(token, `The tag Result says ${Result}.`, 2);
      over = true;
      played.push({ from: token.end, fen: undefined });
    },
    move: (token) => {
      const { chess, places, noted } = line;
      if (line.lost) return;
      const label = nth(line);
      const isDue = !number && (apart || chess.turn() === "w");
      let move: Move;
      try {
        move = chess.move(token.value);
      } catch {
        fault(token, whyNot(chess, token.value));
        line.lost = true;
        return void reached(token.end);
      }
      if (isDue) numbers.push({ at: token.start, label });
      if (move.san !== token.value)
        fault(token, `Standard notation writes this move as ${move.san}.`, 3, move.san);
      const place: Place = {
        title: `${line.opened ? "Variation " : ""}${label} ${move.san}`,
        ...{ fen: chess.fen(), move, range: range(token), state: stateOf(chess), signs: [] },
        // What stood before the first move of a variation is about it.
        ...(places.length === 0 ? noted : nothing()),
      };
      places.push(place);
      line.noted = place;
      token.place = place;
      seen.push({ from: (number ?? token).start, game, place });
      reached(token.end);
    },
  };

  begin(0);
  for (const token of tokens) {
    const { type } = token;
    const header = type === "tag" || type === "fen";
    const moves = type === "number" || type === "move";
    if (header ? begun || over : moves && over) {
      end();
      begin(token.start);
    }
    begun ||= moves || type === "fen";
    if (type === null) fault(token, `“${token.value}” has no meaning here.`);
    else reads[type]?.(token);
    if (type !== "number" && type !== "comment") number = undefined;
    if (type !== "number" && type !== "sign") apart = type !== "move";
  }
  end();
  if (games.length > 1)
    games.forEach(({ lines }, i) => {
      for (const place of lines.flat()) place.title = `Game ${i + 1}, ${place.title}`;
    });

  return {
    ...{ tokens, games, faults, numbers, range },
    at: (offset) => (seen.findLast((s) => s.from <= offset) ?? seen[0]) as (typeof seen)[0],
    before: (offset) => played.findLast((p) => p.from <= offset)?.fen,
  };
}
