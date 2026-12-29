/**
 * A term as a tree, as linguists draw the structure of a sentence: each name over its arguments, which stand in their
 * order from left to right, so that the words of a parse tree read as the sentence.
 */
import type { Item } from "@paidia/protocol";
import { cut, escaped, MUTED, place, ROW, svg, wide } from "../chart.ts";

export interface Term {
  label: string;
  children: Term[];
}

/** From one level to the next, and between two neighbours. */
const [LEVEL, GAP] = [44, 14];
const MAX_LABEL = 40;

/** A term in its place: `x` is the middle of its label, from the middle of the term over it. */
interface Placed {
  label: string;
  x: number;
  children: Placed[];
}
/** How far a term reaches to one side of its middle, level by level. */
type Side = number[];

/** The arguments as near to each other as their widest levels allow, and the name over their middle. */
function placed(term: Term): { term: Placed; left: Side; right: Side } {
  const label = cut(term.label, MAX_LABEL);
  const half = wide([label]) / 2;
  const [left, right]: [Side, Side] = [[], []];
  const children = term.children.map((child) => {
    const own = placed(child);
    const x = Math.max(
      0,
      ...own.left.map((at, i) => (right[i] ?? Number.NEGATIVE_INFINITY) + GAP - at),
    );
    own.left.forEach((at, i) => {
      left[i] ??= x + at;
    });
    own.right.forEach((at, i) => {
      right[i] = x + at;
    });
    return { ...own.term, x };
  });
  const middle = ((children[0]?.x ?? 0) + (children.at(-1)?.x ?? 0)) / 2;
  for (const child of children) child.x -= middle;
  return {
    term: { label, x: 0, children },
    left: [-half, ...left.map((at) => at - middle)],
    right: [half, ...right.map((at) => at - middle)],
  };
}

/** `name` stands above it, and `text` says the same as Prolog does. */
export function tree(name: string, term: Term, text: string): Item {
  const { term: root, left, right } = placed(term);
  const from = Math.min(...left);
  const labels: string[] = [];
  const lines: string[] = [];
  const draw = ({ label, children }: Placed, x: number, y: number) => {
    labels.push(`<text x='${place(x)}' y='${y}'>${escaped(label)}</text>`);
    for (const child of children) {
      lines.push(`M${place(x)} ${y + 6}L${place(x + child.x)} ${y + LEVEL - 15}`);
      draw(child, x + child.x, y + LEVEL);
    }
  };
  draw(root, -from, ROW + 17);
  const title = `${name}, drawn as a tree`;
  const width = Math.max(Math.max(...right) - from, wide([name]));
  return {
    kind: "image/svg+xml",
    data: svg(width, ROW + (left.length - 1) * LEVEL + ROW, title, [
      `<text y='17' fill='${MUTED}'>${escaped(name)}</text>`,
      `<path fill='none' stroke='${MUTED}' d='${lines.join("")}'/>`,
      `<g text-anchor='middle'>${labels.join("")}</g>`,
    ]),
    text,
  };
}
