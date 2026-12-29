/** The parts used of the npm packages that modules/languages/go-game.nix fetches. */

declare module "@sabaki/sgf" {
  export interface Token {
    type: "parenthesis" | "semicolon" | "prop_ident" | "c_value_type" | "invalid";
    value: string;
    pos: number;
  }
  /** A node as the parser gives it: the values of each property, and the nodes after it. */
  export interface SgfNode {
    id: number | null;
    data: Record<string, string[]>;
    children: SgfNode[];
  }
  export function tokenizeIter(text: string): Iterable<Token>;
  export function parseTokens(tokens: Iterable<Token>, options: { getId: () => number }): SgfNode[];
  export function unescapeString(value: string): string;
  /** A point's two letters, as `pd`. */
  export function stringifyVertex(vertex: [number, number]): string;
  /** The points of `aa`, or of the rectangle `aa:cc`. */
  export function parseCompressedVertices(value: string): [number, number][];
}

declare module "@sabaki/go-board" {
  export type Vertex = [number, number];
  /** 1 is Black, -1 White, 0 an empty point. */
  export type Sign = 0 | 1 | -1;
  export default class GoBoard {
    static fromDimensions(width: number, height: number): GoBoard;
    readonly signMap: Sign[][];
    readonly width: number;
    readonly height: number;
    get(vertex: Vertex): Sign | null;
    set(vertex: Vertex, sign: Sign): GoBoard;
    has(vertex: Vertex): boolean;
    clone(): GoBoard;
    makeMove(sign: Sign, vertex: Vertex): GoBoard;
    analyzeMove(sign: Sign, vertex: Vertex): { overwrite: boolean; suicide: boolean; ko: boolean };
    /** How many stones this side has taken. */
    getCaptures(sign: Sign): number;
    stringifyVertex(vertex: Vertex): string;
    getHandicapPlacement(count: number): Vertex[];
  }
}

declare module "slf-parser" {
  export interface Cell {
    type: "black" | "white" | "intersection" | "star" | "empty";
    label?: string;
    mark?: "circle" | "cross" | "square" | "triangle";
  }
  interface Point {
    row: number;
    col: number;
  }
  export interface Diagram {
    title?: string;
    cells: Cell[][];
    lines?: { type: "line" | "arrow"; start: Point; end: Point }[];
    borders: { north: boolean; east: boolean; south: boolean; west: boolean };
    axes?: { x: { labels: string }; y: { labels: number[] } };
  }
  /** Throws `<offset>: Expected …`, or what is wrong with the whole. */
  export function toBoard(text: string): Diagram;
}
