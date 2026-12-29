/**
 * What the package uses of its two libraries, chess.js (the rules) and doken (the tokens).
 * modules/languages/chess.nix fetches them, and build.ts bundles them.
 */
declare module "chess.js" {
  export type Color = "w" | "b";
  export type PieceSymbol = "p" | "n" | "b" | "r" | "q" | "k";
  export interface Move {
    color: Color;
    from: string;
    to: string;
    piece: PieceSymbol;
    captured?: PieceSymbol;
    promotion?: PieceSymbol;
    /** The move in standard algebraic notation, with its `+` or `#`. */
    san: string;
    /** The positions before and after it, as FEN. */
    before: string;
    after: string;
    isEnPassant(): boolean;
    isKingsideCastle(): boolean;
    isQueensideCastle(): boolean;
  }
  export class Chess {
    /** Throws an `Error` that says what is wrong with the FEN. */
    constructor(fen?: string);
    fen(): string;
    turn(): Color;
    /** The rows from the eighth to the first, each from a to h; `null` is an empty square. */
    board(): ({ square: string; type: PieceSymbol; color: Color } | null)[][];
    moveNumber(): number;
    /** Throws where the move is not legal. */
    move(san: string): Move;
    moves(options: { verbose: true }): Move[];
    isCheck(): boolean;
    isCheckmate(): boolean;
    isStalemate(): boolean;
    isInsufficientMaterial(): boolean;
    isThreefoldRepetition(): boolean;
    isDrawByFiftyMoves(): boolean;
  }
}

declare module "doken" {
  export interface Rule {
    type: string;
  }
  export interface Token {
    /** `null` for a character that no rule reads. */
    type: string | null;
    value: string;
    /** Where it starts, in UTF-16 units, and how long it is. */
    pos: number;
    length: number;
  }
  /** A rule whose name starts with `_` gives no token. */
  export function regexRule(
    type: string,
    regex: RegExp,
    options?: { lineBreaks?: boolean; condition?: (match: RegExpExecArray) => boolean },
  ): Rule;
  export function createTokenizer(options: { rules: Rule[] }): (text: string) => Iterable<Token>;
}
