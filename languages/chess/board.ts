/**
 * Draws a position as an SVG image, by its FEN: the pieces, the last move, a check, and the squares and
 * arrows that a comment marks. Each sign has a form of its own beside its colour. The squares are the
 * same on a light and a dark page; the coordinates beside them have the page's colour.
 */
import { Chess, type Color, type Move, type PieceSymbol } from "chess.js";
import type { Mark } from "./game.ts";
import { PIECES } from "./pieces.ts";

/** A square, as wide as a piece, and the room for the coordinates. */
const CELL = 45;
const ROOM = 18;
const SIZE = ROOM + 8 * CELL;

const LIGHT = "#efdcb9";
const DARK = "#b98c5f";
const MOVED = "#557a10";
const TINT = "#d5e04a";
const CHECK = "#c62828";
/** The colours that a comment names by a letter. */
const COLORS: Record<string, string> = { G: "#1b7a2b", R: "#c62828", Y: "#c98a00", B: "#1d56b8" };

export interface View {
  fen: string;
  move?: Move;
  marks?: Mark[];
}

/** A piece's letter in a FEN, a capital for White. */
const letterOf = (type: PieceSymbol, color: Color) => (color === "w" ? type.toUpperCase() : type);

/** The board as an image, small enough to leave room for the words below it; `turned`: as Black sees it. */
export function draw(
  { fen, move, marks = [] }: View,
  title: string,
  { turned = false } = {},
): string {
  const place = (square: string): [number, number] => {
    const [x, y] = ["abcdefgh".indexOf(square[0] ?? ""), 8 - Number(square[1])];
    return turned ? [7 - x, 7 - y] : [x, y];
  };
  /** The left upper corner of a square, or its middle. */
  const at = (square: string, by = 0) =>
    place(square).map((n, axis) => n * CELL + by * CELL + (axis === 0 ? ROOM : 0)) as [
      number,
      number,
    ];
  const drawn: string[] = [];
  const use = (letter: string, [x, y]: number[], scale = 1) =>
    drawn.push(
      `<use href='#${letter}' ${scale === 1 ? `x='${x}' y='${y}'` : `transform='translate(${x} ${y}) scale(${scale})'`}/>`,
    );

  const chess = new Chess(fen);
  const pieces = chess
    .board()
    .flat()
    .flatMap((p) => (p ? [{ ...p, letter: letterOf(p.type, p.color) }] : []));

  // The dark squares are one path over a light ground, which is the same from both sides.
  const dark = Array.from({ length: 32 }, (_, i) => {
    const y = i >> 2;
    return `M${ROOM + ((i % 4) * 2 + 1 - (y % 2)) * CELL} ${y * CELL}h${CELL}v${CELL}h-${CELL}z`;
  });
  drawn.push(
    `<path fill='${LIGHT}' d='M${ROOM} 0h${8 * CELL}v${8 * CELL}h-${8 * CELL}z'/>`,
    `<path fill='${DARK}' d='${dark.join("")}'/>`,
  );
  // Where the piece came from has a broken frame, where it stands now a whole one.
  if (move && move.san !== "--")
    for (const square of [move.from, move.to]) {
      const [x, y] = at(square);
      drawn.push(
        `<rect x='${x + 1.5}' y='${y + 1.5}' width='${CELL - 3}' height='${CELL - 3}' fill='${TINT}' fill-opacity='.5' stroke='${MOVED}' stroke-width='3'${square === move.from ? " stroke-dasharray='6 5'" : ""}/>`,
      );
    }
  for (const { color, from, to } of marks)
    if (!to) {
      const [x, y] = at(from, 0.5);
      drawn.push(
        `<circle cx='${x}' cy='${y}' r='20' fill='none' stroke='${COLORS[color] ?? COLORS["G"]}' stroke-width='3'/>`,
      );
    }
  for (const { letter, square } of pieces) use(letter, at(square));

  // The piece that was taken, small in the corner of the square where it stood.
  let taken = "";
  if (move?.captured) {
    taken = letterOf(move.captured, move.color === "w" ? "b" : "w");
    const [x, y] = at(move.isEnPassant() ? `${move.to[0]}${move.from[1]}` : move.to);
    drawn.push(`<circle cx='${x + 35}' cy='${y + 10}' r='9.5' fill='#fff' fill-opacity='.85'/>`);
    use(taken, [x + 26, y], 0.4);
  }
  for (const { color, from, to } of marks)
    if (to) {
      const [[x, y], [u, v]] = [at(from, 0.5), at(to, 0.5)];
      const long = Math.hypot(u - x, v - y) || 1;
      const angle = (Math.atan2(v - y, u - x) * 180) / Math.PI;
      const neck = long - 16;
      drawn.push(
        `<path fill='${COLORS[color] ?? COLORS["G"]}' fill-opacity='.8' transform='translate(${x} ${y}) rotate(${Math.round(angle * 100) / 100})' d='M0-3H${Math.round(neck)}V-9L${Math.round(long)} 0L${Math.round(neck)} 9V3H0z'/>`,
      );
    }
  // A check: the king's square has a frame and the notation's sign, + or #.
  const king = pieces.find((p) => p.type === "k" && p.color === chess.turn());
  if (king && chess.isCheck()) {
    const [x, y] = at(king.square);
    drawn.push(
      `<rect x='${x + 1.5}' y='${y + 1.5}' width='${CELL - 3}' height='${CELL - 3}' fill='none' stroke='${CHECK}' stroke-width='3'/>`,
      `<circle cx='${x + 36}' cy='${y + 9}' r='8' fill='${CHECK}'/>`,
      `<text x='${x + 36}' y='${y + 14}' font-size='14' font-weight='bold' text-anchor='middle' fill='#fff'>${chess.isCheckmate() ? "#" : "+"}</text>`,
    );
  }
  const names = Array.from({ length: 8 }, (_, i) => {
    const middle = (i + 0.5) * CELL;
    return `<text x='${ROOM + middle}' y='${8 * CELL + 14}'>${"abcdefgh"[turned ? 7 - i : i]}</text><text x='8' y='${middle + 4}'>${turned ? i + 1 : 8 - i}</text>`;
  });
  const used = new Set([...pieces.map((p) => p.letter), taken]);
  const shapes = [...used].flatMap((l) => (PIECES[l] ? [`<g id='${l}'>${PIECES[l]}</g>`] : []));
  return [
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${SIZE} ${SIZE}' width='${SIZE}' height='${SIZE}' font-family='sans-serif'>`,
    `<title>${title}</title><defs>${shapes.join("")}</defs>`,
    ...drawn,
    `<g fill='var(--pg-muted, currentColor)' font-size='12' text-anchor='middle'>${names.join("")}</g></svg>`,
  ].join("");
}
