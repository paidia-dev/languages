/** What the package says of a move, a position and an error, in words. chess.js gives every fact in them. */
import type { Chess, Color, Move, PieceSymbol } from "chess.js";

const SIDES: Record<Color, string> = { w: "White", b: "Black" };
const NAMES: Record<PieceSymbol, string> = {
  k: "king",
  q: "queen",
  r: "rook",
  b: "bishop",
  n: "knight",
  p: "pawn",
};

/** What the signs after a move mean, by the numbers of the PGN standard (`$4`). */
const SIGNS: Record<string, string> = {
  1: "A good move.",
  2: "A mistake.",
  3: "A brilliant move.",
  4: "A blunder.",
  5: "An interesting move.",
  6: "A doubtful move.",
  7: "The only move.",
  10: "The position is equal.",
  13: "The position is unclear.",
  14: "White is slightly better.",
  15: "Black is slightly better.",
  16: "White is better.",
  17: "Black is better.",
  18: "White is winning.",
  19: "Black is winning.",
  22: "White is in zugzwang: any move makes things worse.",
  23: "Black is in zugzwang: any move makes things worse.",
  36: "White has the initiative.",
  37: "Black has the initiative.",
  40: "White has the attack.",
  41: "Black has the attack.",
  44: "White has compensation for the lost material.",
  45: "Black has compensation for the lost material.",
};
/** The signs that have characters of their own: `!` is `$1`, `?!` is `$6`. */
const WRITTEN = ["", "!", "?", "!!", "??", "!?", "?!"];

/** What a sign means, `??` or `$4`; nothing for a number that is not in the table. */
export const meaning = (sign: string): string | undefined =>
  SIGNS[sign.startsWith("$") ? sign.slice(1) : WRITTEN.indexOf(sign)];

/** A sign as characters, `??` for `$4`: empty for one that has only a number. */
export const glyph = (sign: string): string =>
  sign.startsWith("$") ? (WRITTEN[Number(sign.slice(1))] ?? "") : sign;

/** `White's queen goes from h5 to f7 and takes the pawn.` */
export function inWords(move: Move): string {
  const side = SIDES[move.color];
  // chess.js's null move, `--`, which some programs write to show a threat.
  if (move.san === "--") return `${side} passes.`;
  if (move.isKingsideCastle()) return `${side} castles on the king's side.`;
  if (move.isQueensideCastle()) return `${side} castles on the queen's side.`;
  const parts = [`goes from ${move.from} to ${move.to}`];
  if (move.captured)
    parts.push(`takes ${move.isEnPassant() ? "a pawn in passing" : `the ${NAMES[move.captured]}`}`);
  if (move.promotion) parts.push(`becomes a ${NAMES[move.promotion]}`);
  const last = parts.pop();
  return `${side}'s ${NAMES[move.piece]} ${parts.length > 0 ? `${parts.join(", ")} and ` : ""}${last}.`;
}

/** What there is to say of the position that `chess` has reached: a check, an end, a draw to claim. */
export function stateOf(chess: Chess): string {
  if (chess.isCheckmate()) return `Checkmate: ${SIDES[chess.turn() === "w" ? "b" : "w"]} wins.`;
  if (chess.isStalemate()) return `Stalemate: ${SIDES[chess.turn()]} has no move, a draw.`;
  if (chess.isInsufficientMaterial()) return "A draw: neither side can give mate.";
  const claim = chess.isThreefoldRepetition()
    ? "The position has come up three times"
    : chess.isDrawByFiftyMoves()
      ? "Fifty moves without a capture or a pawn's move"
      : undefined;
  return [chess.isCheck() ? "Check." : "", claim ? `${claim}: a player can claim a draw.` : ""]
    .filter(Boolean)
    .join(" ");
}

/** The pieces of a position by their squares: `White: king e1, rooks a1 h1. Black: king e8.` */
function pieces(chess: Chess): string {
  const all = chess.board().flat();
  const side = (color: Color) =>
    Object.entries(NAMES)
      .flatMap(([type, name]) => {
        const at = all.flatMap((p) => (p?.type === type && p.color === color ? [p.square] : []));
        return at.length > 0 ? [`${name}${at.length > 1 ? "s" : ""} ${at.join(" ")}`] : [];
      })
      .join(", ");
  return `White: ${side("w")}. Black: ${side("b")}.`;
}

/** Whose turn it is; nothing after the end of a game. */
export const turn = (chess: Chess): string =>
  chess.isCheckmate() || chess.isStalemate() ? "" : `${SIDES[chess.turn()]} to move.`;

/** A position for a reader who does not see the board: whose turn it is, what stateOf() says, every piece. */
export const boardInWords = (chess: Chess): string =>
  [turn(chess), stateOf(chess), pieces(chess)].filter(Boolean).join(" ");

/** Why the text `written` is no move in the position that `chess` is at. */
export function whyNot(chess: Chess, written: string): string {
  const legal = chess.moves({ verbose: true });
  if (legal.length === 0) return `The game is over before this move. ${stateOf(chess)}`;
  const side = SIDES[chess.turn()];
  const check = chess.isCheck() ? ` ${side} is in check.` : "";
  if (/^[O0]-[O0]/.test(written)) return `${side} cannot castle on this side here.${check}`;
  const [, letter = "", to] = /^([KQRBN]?)[a-h]?[1-8]?[-x]?([a-h][1-8])/.exec(written) ?? [];
  if (to === undefined) return `“${written}” is not a move.`;
  const piece = (letter.toLowerCase() || "p") as PieceSymbol;
  const there = legal.filter((m) => m.piece === piece && m.to === to).map((m) => m.san);
  if (there.length > 0)
    return `Here a ${NAMES[piece]}'s move to ${to} is written ${there.join(" or ")}.`;
  return `${piece === "k" ? "The" : "No"} ${side.toLowerCase()} ${NAMES[piece]} ${piece === "k" ? "cannot" : "can"} go to ${to}.${check}`;
}
