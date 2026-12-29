/**
 * The board as SVG, in units of a tenth of the distance between two lines. The colours are the
 * board's own, so that it looks the same on a light and a dark page. Stones of one colour are one
 * path of dots, which keeps a game of 300 positions small.
 */
import type { Sign, Vertex } from "@sabaki/go-board";
import { colour, count, type Node, said, type Shape, type View } from "./game.ts";

const [WOOD, INK, BLACK, WHITE] = ["#e3bd7c", "#4b3a1d", "#1c1c1e", "#fdfdfb"];
/** The ring on the last stone, and arrows: seen on wood, on black and on white. */
const ACCENT = "#d9480f";

const SHAPES: Record<Shape, string> = {
  triangle: "m0-3.2 2.9 5h-5.8z",
  square: "m-2.3-2.3h4.6v4.6h-4.6z",
  circle: "m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0",
  cross: "m-2.2-2.2 4.4 4.4m0-4.4-4.4 4.4",
  black: "m-1.6-1.6h3.2v3.2h-3.2z",
  white: "m-1.6-1.6h3.2v3.2h-3.2z",
  gap: "m-5-5h10v10h-10z",
};

const escaped = (text: string) =>
  text
    // biome-ignore lint/suspicious/noControlCharactersInRegex: XML has no place for these.
    .replace(/[\0-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]/gu, "")
    .replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c] ?? c);

/**
 * Whose turn it is, and who took how many. Whoever sees the board knows the turn by the ring on the last stone,
 * so without `unseen` it is said only at a start and where one colour moves twice.
 */
export function state({ board, move, next }: Node, unseen = false): string {
  const other = move && (move.sign > 0 ? -1 : 1);
  const turn = next ?? other;
  const taken = ([1, -1] as const)
    .filter((sign) => board.getCaptures(sign) > 0)
    .map((sign) => `${colour(sign)} has taken ${count(board.getCaptures(sign), "stone")}.`);
  return [
    ...(turn && (unseen || turn !== other) ? [`${colour(turn)} is next.`] : []),
    ...taken,
  ].join(" ");
}

/** The same after the last move. */
export function caption(node: Node, view: View, unseen = false): string {
  const last = said(node, view);
  return [last && `${last}.`, state(node, unseen)].filter(Boolean).join(" ");
}

export function draw(node: Node, view: View): string {
  const { board, numbers, marks, lines, move } = node;
  const { left, top, right, bottom, columns, rows, stars } = view;
  const named = rows.some(Boolean);
  // Past a side without an edge the lines go on to the end of the picture.
  const [x0, y0] = [left * 10 - (named ? 14 : 8), top * 10 - 8];
  const [x1, y1] = [right * 10 - (right < board.width ? 5 : 2), bottom * 10 + (named ? 4 : -2)];
  const [west, north] = [left ? left * 10 - 5 : 0, top ? top * 10 - 5 : 0];
  const [east, south] = [
    right * 10 - (right < board.width ? 5 : 10),
    bottom * 10 - (bottom < board.height ? 5 : 10),
  ];
  const parts: string[] = [];
  const path = (d: string, look: string) => {
    if (d) parts.push(`<path d='${d}' ${look}/>`);
  };
  const write = (text: string, x: number, y: number, size: number, fill: string) =>
    parts.push(
      `<text x='${x}' y='${y}' dy='.35em' font-size='${size}' fill='${fill}'>${escaped(text)}</text>`,
    );
  const dots = (points: Vertex[]) => points.map(([x, y]) => `M${x * 10} ${y * 10}h0`).join("");
  const across = Array.from({ length: right - left }, (_, i) => left + i);
  const down = Array.from({ length: bottom - top }, (_, i) => top + i);
  const cells = down.flatMap((y) => across.map((x): Vertex => [x, y]));
  const stones = (sign: Sign) => cells.filter((at) => board.get(at) === sign);
  const [black, white] = [stones(1), stones(-1)];

  path(
    [
      ...across.map((x) => `M${x * 10} ${north}V${south}`),
      ...down.map((y) => `M${west} ${y * 10}H${east}`),
    ].join(""),
    `stroke='${INK}' stroke-width='.45'`,
  );
  path(dots(stars), `stroke='${INK}' stroke-width='2.2'`);
  if (named) {
    for (const x of across) write(columns[x] ?? "", x * 10, bottom * 10 - 0.5, 5.6, INK);
    for (const y of down) write(rows[y] ?? "", left * 10 - 9.5, y * 10, 5.6, INK);
  }
  path(dots(black), `stroke='${BLACK}' stroke-width='9.4'`);
  path(dots(white), `stroke='${INK}' stroke-width='9.4'`);
  path(dots(white), `stroke='${WHITE}' stroke-width='8.6'`);

  /** What is written on a point: white on a black stone, else dark, on wood without the lines. */
  const ink = (at: Vertex) => (board.get(at) === 1 ? WHITE : BLACK);
  const label = (text: string, [x, y]: Vertex, fill: string) =>
    write(text, x * 10, y * 10, text.length < 3 ? 5.6 : 14 / text.length, fill);
  for (const { at, shape, label: text } of marks) {
    const d = `M${at[0] * 10} ${at[1] * 10}`;
    if (shape === "gap") path(d + SHAPES.gap, `fill='${WOOD}' stroke='none'`);
    else if (shape === "black" || shape === "white")
      path(
        d + SHAPES[shape],
        `fill='${shape === "black" ? BLACK : WHITE}' stroke='${INK}' stroke-width='.4'`,
      );
    else if (shape) path(d + SHAPES[shape], `stroke='${ink(at)}' stroke-width='.9'`);
    if (text === undefined) continue;
    if (!board.get(at)) path(`${d}h0`, `stroke='${WOOD}' stroke-width='8'`);
    label(text, at, ink(at));
  }
  for (const [point, number] of numbers) {
    const at = point.split(",").map(Number) as Vertex;
    const marked = marks.some((mark) => mark.at[0] === at[0] && mark.at[1] === at[1]);
    if (board.get(at) && !marked) label(number, at, ink(at));
  }
  if (move?.at && board.get(move.at))
    path(
      `M${move.at[0] * 10 - 3.9} ${move.at[1] * 10}a3.9 3.9 0 1 0 7.8 0a3.9 3.9 0 1 0-7.8 0`,
      `stroke='${ACCENT}' stroke-width='.9'`,
    );
  for (const { from, to, arrow } of lines)
    path(
      `M${from.map((n) => n * 10).join(" ")}L${to.map((n) => n * 10).join(" ")}`,
      `stroke='${ACCENT}' stroke-width='1.2'${arrow ? " marker-end='url(#head)'" : ""}`,
    );

  const [width, height] = [x1 - x0, y1 - y0];
  // A small board is not blown up, and a large one is no higher than an output's place.
  const scale = Math.min(3.5, 400 / height);
  const head = lines.length
    ? `<marker id='head' viewBox='0 0 4 4' refX='3.4' refY='2' markerWidth='4' markerHeight='4' orient='auto'><path d='M0 0 4 2 0 4z' fill='${ACCENT}' stroke='none'/></marker>`
    : "";
  // The page reads the title to whoever does not see the picture.
  const title = `A Go board with ${black.length} black and ${count(white.length, "white stone")}. ${caption(node, view, true)}`;
  return `<svg xmlns='http://www.w3.org/2000/svg' viewBox='${x0} ${y0} ${width} ${height}' width='${Math.round(width * scale)}' height='${Math.round(height * scale)}' fill='none' stroke-linecap='round' stroke-linejoin='round' font-family='system-ui,sans-serif' text-anchor='middle'><title>${title}</title>${head}<rect x='${x0}' y='${y0}' width='${width}' height='${height}' rx='2' fill='${WOOD}'/>${parts.join("")}</svg>`;
}

/** The board as text. */
export function inText({ board }: Node, { left, top, right, bottom, columns, rows }: View): string {
  const signs = { "1": "X", "0": ".", "-1": "O" };
  const line = (name: string, cells: string[]) =>
    `${name.padStart(2)} ${cells.join(" ")}`.trimEnd();
  const body = board.signMap.slice(top, bottom).map((row, i) =>
    line(
      rows[top + i] ?? "",
      row.slice(left, right).map((sign) => signs[sign]),
    ),
  );
  const names = columns.slice(left, right);
  return [
    "X is Black, O is White.",
    ...body,
    ...(names.some(Boolean) ? [line("", names)] : []),
  ].join("\n");
}
