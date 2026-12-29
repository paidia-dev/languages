/**
 * The parts of a chart that a package draws itself, as SVG in the page's colours: the frame, letters with their
 * width, the marks of an axis, and bars. The words of a picture are described.ts's.
 */

import type { PictureArea } from "@paidia/protocol";

/** The page's colours, and others for a page without the framework's sheet. */
export const [INK, TRACK, LINE, MUTED] = [
  "var(--pg-accent, #0b6fb8)",
  "var(--pg-code-bg, #8882)",
  "var(--pg-border, #8884)",
  "var(--pg-muted, currentColor)",
];
/** From one line of text to the next. */
export const ROW = 24;
/** A chart is as wide where it needs no more: what a playground has on a telephone. */
export const WIDTH = 284;
/** A character of the letters, which are 13 px high. */
const EM = 7.9;
/** Letters that are twice as wide: Chinese, Japanese and Korean ones, and pictures. */
const WIDE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60]|\p{Emoji_Presentation}/gu;

/** A text as a part of an SVG, also in an attribute, without the characters that XML has no place for. */
export const escaped = (text: string) =>
  text
    // biome-ignore lint/suspicious/noControlCharactersInRegex: those are the ones.
    .replace(/[\0-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]/gu, "")
    .replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const cut = (text: string, length: number) => {
  const signs = [...text];
  return signs.length > length ? `${signs.slice(0, length - 1).join("")}…` : text;
};
/** The width of the widest of these texts. */
export const wide = (texts: readonly string[]) =>
  Math.max(0, ...texts.map((text) => [...text].length + (text.match(WIDE)?.length ?? 0))) * EM;

/** A number of a drawing: a hundredth of a pixel is enough. */
export const place = (n: number) => Math.round(n * 100) / 100;

export function svg(width: number, height: number, title: string, parts: readonly string[]) {
  const [w, h] = [Math.ceil(width), Math.ceil(height)];
  return [
    `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}' font-family='ui-monospace, Menlo, Consolas, monospace' font-size='13' fill='currentColor'>`,
    `<title>${escaped(cut(title, 300))}</title>`,
    ...parts,
    "</svg>",
  ].join("");
}

/** Whole numbers for the marks of an axis, `most` of them or fewer: all, or each second, fifth, tenth, … */
export function marks(from: number, to: number, most: number): number[] {
  const least = Math.max(1, (to - from) / Math.max(1, most));
  const ten = 10 ** Math.floor(Math.log10(least));
  const step = [1, 2, 5, 10].map((n) => n * ten).find((n) => n >= least) ?? least;
  const first = Math.ceil(from / step);
  return Array.from({ length: Math.floor(to / step) - first + 1 }, (_, i) => (first + i) * step);
}

/** A row of a chart of bars, or without a value only words. */
export interface Bar {
  label: string;
  /** How far it is set in: what belongs to a row above it stands one further. */
  depth?: number;
  value?: number;
  /** What stands at its end, in columns: the value first. */
  words?: string[];
}

const MAX_LABEL = 26;
/** A shorter scale does not tell bars apart, so a chart with long words is wider than `WIDTH`. */
const MIN_ACROSS = 80;

interface Look {
  /** What the bars are, above them. */
  heading?: string;
  /** What the scale reaches at least, so that charts beside each other have the same. */
  scale?: readonly [from: number, to: number];
}

/** Bars one below the other, from zero to the right, or to the left for a negative value. */
export function bars(
  title: string,
  rows: readonly Bar[],
  { heading = "", scale = [0, 0] }: Look = {},
): string {
  const labels = rows.map(({ label }) => cut(label, MAX_LABEL));
  const values = rows.map(({ value = 0 }) => value);
  const [from, to] = [Math.min(0, scale[0], ...values), Math.max(0, scale[1], ...values)];
  const columns = Math.max(0, ...rows.map(({ words = [] }) => words.length));
  const widths = Array.from({ length: columns }, (_, i) =>
    wide(rows.map(({ words = [] }) => words[i] ?? "")),
  );
  const labelAt = rows.map(({ depth = 0 }) => depth * 14);
  const left = Math.max(0, ...labels.map((label, i) => wide([label]) + (labelAt[i] ?? 0))) + 10;
  const right = widths.reduce((sum, width) => sum + width + 10, 0);
  const across = Math.max(MIN_ACROSS, WIDTH - left - right);
  const x = (value: number) => left + ((value - from) / (to - from || 1)) * across;
  const top = heading === "" ? 0 : ROW;
  const bottom = top + rows.length * ROW;
  const drawn = rows.map(({ value, words = [] }, i) => {
    const y = top + i * ROW;
    const label = `<text x='${labelAt[i]}' y='${y + 17}'>${escaped(labels[i] ?? "")}</text>`;
    if (value === undefined) return label;
    let end = left + across;
    return [
      label,
      `<path fill='${TRACK}' d='M${place(left)} ${y + 6}h${place(across)}v12h${place(-across)}z'/>`,
      value === 0 ? "" : bar(x(0), x(value), y + 6),
      ...words.map((word, column) => {
        end += 10 + (widths[column] ?? 0);
        const look = column > 0 ? ` fill='${MUTED}'` : "";
        return `<text x='${place(end)}' y='${y + 17}' text-anchor='end'${look}>${escaped(word)}</text>`;
      }),
    ].join("");
  });
  const head = `<text x='0' y='17' fill='${MUTED}' font-family='sans-serif'>${escaped(heading)}</text>`;
  const zero = `<path stroke='${MUTED}' d='M${place(x(0))} ${top + 2}V${bottom - 2}'/>`;
  return svg(left + across + right, bottom, title, [
    ...(heading === "" ? [] : [head]),
    ...drawn,
    ...(from < 0 ? [zero] : []),
  ]);
}

/** Where a row is in the picture, counted with the heading, for an area: the page cuts it off at the picture's end. */
export const rowBox = (row: number): PictureArea["box"] => [0, row * ROW, 10_000, ROW];

/** One bar from zero to its value, round at that end. */
function bar(zero: number, end: number, y: number): string {
  const long = Math.max(Math.abs(end - zero), 2);
  const [way, round] = [end < zero ? -1 : 1, Math.min(3, long)];
  const straight = way * (long - round);
  const side = way * round;
  return `<path fill='${INK}' d='M${place(zero)} ${y}h${place(straight)}q${side} 0 ${side} ${round}v${12 - 2 * round}q0 ${round} ${-side} ${round}h${place(-straight)}z'/>`;
}
