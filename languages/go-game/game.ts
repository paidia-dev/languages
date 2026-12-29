/**
 * A game as the positions that its text goes through, whichever notation it is in (sgf.ts,
 * diagram.ts). The rules are those of @sabaki/go-board: what a move takes, the simple ko, and a
 * stone without a liberty. This file puts them into words.
 */
import type GoBoard from "@sabaki/go-board";
import type { Sign, Vertex } from "@sabaki/go-board";

/** A place in the text, in UTF-16 units. */
export interface Span {
  from: number;
  to: number;
}

/** What is wrong or doubtful at a place; a warning where some rules allow it. */
export interface Problem extends Span {
  message: string;
  warning?: boolean;
}

/** What the pointer finds at a place. */
export interface Hint extends Span {
  text: string;
}

/** What of the board is drawn, and how its columns and rows are called ("" for no name). */
export interface View {
  left: number;
  top: number;
  right: number;
  bottom: number;
  columns: string[];
  rows: string[];
  stars: Vertex[];
}

export type Shape = "triangle" | "square" | "circle" | "cross" | "black" | "white" | "gap";

/** One position, and the part of the text that leads to it. */
export interface Node extends Span {
  board: GoBoard;
  /** How many moves were played, and whether this position is one more. */
  count: number;
  plays: boolean;
  /** The last move; none once stones were put on the board. A pass has no point. */
  move?: { sign: Sign; taken: number; at?: Vertex };
  /** Whose turn it is, where the text says so: by a sign of its own or by the move that follows. */
  next?: Sign | undefined;
  /** The numbers on the stones, by point. */
  numbers: Map<string, string>;
  marks: { at: Vertex; shape?: Shape; label?: string }[];
  lines: { from: Vertex; to: Vertex; arrow: boolean }[];
  comment: string;
  /** Which line of play it belongs to; "" for the main line. */
  line: string;
}

/** The position before anything is said of it. */
export const start = (board: GoBoard, line = ""): Node => ({
  from: 0,
  to: 0,
  board,
  count: 0,
  plays: false,
  numbers: new Map(),
  marks: [],
  lines: [],
  comment: "",
  line,
});

export interface Game {
  view: View;
  /** In the order of the text, so the main line comes first. */
  nodes: Node[];
  /** What is shown when the cursor is on no move. */
  whole: Node;
  /** The position that the text before the cursor leads to. */
  at(offset: number): Node | undefined;
}

export interface Reading {
  games: Game[];
  problems: Problem[];
  hints: Hint[];
  /** Whether the text could not be read to its end. */
  broken: boolean;
}

export const colour = (sign: Sign) => (sign > 0 ? "Black" : "White");
export const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
/** The point as players call it; "" where the board has no names, or none for the column. */
export const nameOf = ({ columns, rows }: View, [x, y]: Vertex) =>
  columns[x] ? `${columns[x]}${rows[y]}` : "";

/** Plays the next move, a pass without a point, and says what is doubtful about it. */
export function play(
  node: Node,
  sign: Sign,
  at: Vertex | undefined,
  view: View,
): Omit<Problem, keyof Span> | undefined {
  const { board } = node;
  node.plays = true;
  node.move = { sign, taken: 0, ...(at && { at }) };
  if (!at) return undefined;
  node.board = board.makeMove(sign, at);
  node.move.taken = node.board.getCaptures(sign) - board.getCaptures(sign);

  const { overwrite, ko, suicide } = board.analyzeMove(sign, at);
  const [who, where] = [colour(sign), nameOf(view, at) || "this point"];
  if (overwrite) return { message: `There is already a stone on ${where}.` };
  if (ko)
    return {
      message: `This is a ko: ${who} may not take back on ${where} at once, as the position would repeat. ${who} has to play elsewhere first.`,
    };
  if (suicide)
    return {
      message: `The stone on ${where} takes nothing and has no liberty: no point next to it, or to the stones it joins, is empty. Most rules forbid this move.`,
      warning: true,
    };
  return undefined;
}

/** The last move in words: `Black 37 at P10 takes 2 stones`. */
export function said({ move, count: number }: Node, view: View): string {
  if (!move) return "";
  const who = `${colour(move.sign)} ${number}`;
  if (!move.at) return `${who} passes`;
  const where = nameOf(view, move.at);
  const taken = move.taken ? ` takes ${count(move.taken, "stone")}` : "";
  return `${who}${where && ` at ${where}`}${taken}`;
}
