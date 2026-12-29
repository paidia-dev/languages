/**
 * What a model draws with the functions of MiniZinc's own `ide/vis.mzn`, such as `vis_gantt`. MiniZinc sends the
 * data of each drawing and the name of a page of its library, which loads its scripts from the web. So a schedule,
 * a packing and bars are drawn here, in the page's colours, and the rest is a table or words.
 */
import type { Item } from "@paidia/protocol";
import {
  type Bar,
  bars,
  cut,
  escaped,
  INK,
  LINE,
  marks,
  MUTED,
  place,
  ROW,
  svg,
  TRACK,
  WIDTH,
  wide,
} from "../chart.ts";
import { described } from "../described.ts";
import { cell, count, grouped, MAX_ROWS, note, table } from "../show.ts";
import type { Drawing } from "./stream.ts";

/** What a solution says to a drawing, and when it came, in milliseconds since the start. */
export interface Moment {
  time: number;
  data: unknown;
}

/** As many rows of one picture; the rest are counted. */
const MOST = 100;
const MAX_LABEL = 26;
/** A picture that needs more room than a telephone has takes no more than this. */
const [MAX_WIDTH, MAX_HEIGHT] = [640, 420];

const short = (n: number) => String(Number(n.toPrecision(6)));

function extent(numbers: number[]): [from: number, to: number] {
  let [from, to] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (const n of numbers) [from, to] = [Math.min(from, n), Math.max(to, n)];
  return from <= to ? [from, to] : [0, 0];
}

const picture = (title: string, data: string, lines: string[]): Item => ({
  kind: "image/svg+xml",
  data,
  text: described(title, lines),
});

/** The numbers beside an axis of so many pixels, each with room of its own. */
const axis = (from: number, to: number, across: number) =>
  marks(from, to, across / (wide([short(from), short(to)]) + 14));

/** The names that a picture has room for, each with so many rows, and how many more there are. */
function rowsOf(labels: string[], rows = 1): { names: string[]; more: string[] } {
  const names = labels.slice(0, Math.ceil(MOST / rows)).map((label) => cut(label, MAX_LABEL));
  const rest = labels.length - names.length;
  return { names, more: rest > 0 ? [`and ${grouped(rest)} more`] : [] };
}
const label = (text: string, row: number, look = "") =>
  `<text x='0' y='${row * ROW + 17}'${look}>${escaped(text)}</text>`;

interface Tasks {
  labels: string[];
  colors?: string[];
}
interface Schedule {
  start: number[];
  dur: number[];
}

/** Tasks one below the other, each a bar from its start to its end. */
function gantt({ labels, colors = [] }: Tasks, all: Schedule[]) {
  const endsOf = ({ start, dur }: Schedule) => start.map((from, i) => from + (dur[i] ?? 0));
  const [low] = extent(all.flatMap(({ start }) => start));
  const [, high] = extent(all.flatMap(endsOf));
  // Late in the day, the picture begins with the first task and not at midnight.
  const first = low < 0 || low > high / 2 ? low : 0;
  const [shortest] = extent(all.flatMap(({ dur }) => dur.filter((long) => long > 0)));
  const { names, more } = rowsOf(labels);
  const left = wide(names) + 12;
  const needed = ((high - first) / (shortest || 1)) * 6;
  const across = Math.max(120, WIDTH - left - 12, Math.min(needed, MAX_WIDTH - left - 12));
  const x = (time: number) => left + ((time - first) / (high - first || 1)) * across;
  const bottom = names.length * ROW;
  const times = axis(first, high, across);
  const tracks = names.map(
    (_, i) => `M${place(left)} ${i * ROW + 4}h${place(across)}v16H${place(left)}z`,
  );
  const behind = [
    `<path fill='${TRACK}' d='${tracks.join("")}'/>`,
    `<path stroke='${LINE}' d='${times.map((t) => `M${place(x(t))} 0V${bottom + 2}`).join("")}'/>`,
    ...times.map(
      (t) =>
        `<text x='${place(x(t))}' y='${bottom + 17}' text-anchor='middle' fill='${MUTED}'>${t}</text>`,
    ),
    ...names.map((name, i) => label(name, i)),
    ...more.map((words) => label(words, names.length + 1, ` fill='${MUTED}'`)),
  ];
  return (schedule: Schedule): Item => {
    const { start } = schedule;
    const ends = endsOf(schedule);
    const title = `${count(start.length, "task")} from ${extent(start)[0]} to ${extent(ends)[1]}`;
    const tasks = names.map((_, i) => {
      const [begin, end] = [x(start[i] ?? 0), x(ends[i] ?? 0)];
      const box = `x='${place(begin)}' y='${i * ROW + 4}' width='${place(Math.max(3, end - begin))}' height='16' rx='3'`;
      // A colour of the model's own may be that of the page.
      const colour = colors[i];
      const look = colour
        ? `fill='${escaped(colour)}' stroke='${MUTED}' stroke-width='.75'`
        : `fill='${INK}'`;
      return `<rect ${box} ${look}/>`;
    });
    return picture(
      title,
      svg(left + across + 12, bottom + (1 + more.length) * ROW, title, [...behind, ...tasks]),
      labels.map((name, i) => `${name}: ${start[i]} to ${ends[i]}`),
    );
  };
}

interface Shapes {
  rectIndexSet: string[];
  rectX: number[];
  rectY: number[];
  rectDx: number[];
  rectDy: number[];
  shapeIndexSet: string[];
  /** The rectangles of each shape, by their names. */
  shape: (string | null)[][];
}
interface Packing {
  x: number[];
  y: number[];
  /** The name of each thing's shape. */
  kind: string[];
}
interface Rect {
  x: number;
  y: number;
  dx: number;
  dy: number;
}

/** Things in the plane, each of one or more rectangles, `y` upwards. */
function boxes(user: Shapes, all: Packing[]) {
  const rects = new Map(
    user.rectIndexSet.map((name, i): [string, Rect] => {
      const [x = 0, y = 0, dx = 0, dy = 0] = [user.rectX, user.rectY, user.rectDx, user.rectDy].map(
        (numbers) => numbers[i],
      );
      return [name, { x, y, dx, dy }];
    }),
  );
  const shapes = new Map(
    user.shape.map((names, i) => [
      user.shapeIndexSet[i],
      names.flatMap((name) => (name === null ? [] : (rects.get(name) ?? []))),
    ]),
  );
  const thingsOf = ({ x, y, kind }: Packing) =>
    kind.map((name, i) => ({
      name,
      rects: (shapes.get(name) ?? []).map((rect) => ({
        ...rect,
        x: rect.x + (x[i] ?? 0),
        y: rect.y + (y[i] ?? 0),
      })),
    }));
  const boundsOf = (packings: Packing[]) => {
    const every = packings.flatMap(thingsOf).flatMap((thing) => thing.rects);
    return [
      ...extent([0, ...every.flatMap(({ x, dx }) => [x, x + dx])]),
      ...extent([0, ...every.flatMap(({ y, dy }) => [y, y + dy])]),
    ] as const;
  };
  const [west, east, south, north] = boundsOf(all);
  const [across, up] = [east - west || 1, north - south || 1];
  const left = wide([short(south), short(north)]) + 10;
  // As large as a telephone has room for, or larger where every name then has room in its box.
  const fits = Math.min(48, (WIDTH - left - 12) / across, MAX_HEIGHT / up);
  const named = [...shapes].map(([name = "", own]) => {
    const [, dx] = extent(own.map((rect) => rect.dx));
    return (wide([name]) + 8) / (dx || 1);
  });
  const most = Math.min((MAX_WIDTH - left - 12) / across, MAX_HEIGHT / up);
  const [, needed] = extent(named);
  const unit = needed <= most ? Math.max(fits, needed) : fits;
  const x = (n: number) => place(left + (n - west) * unit);
  const y = (n: number) => place(8 + (north - n) * unit);
  const [xs, ys] = [axis(west, east, across * unit), marks(south, north, (up * unit) / ROW)];
  const [right, bottom] = [x(east), y(south)];
  const behind = [
    `<path fill='${TRACK}' d='M${left} 8H${right}V${bottom}H${left}z'/>`,
    `<path stroke='${LINE}' d='${[...xs.map((n) => `M${x(n)} ${bottom}v4`), ...ys.map((n) => `M${left} ${y(n)}h-4`)].join("")}'/>`,
    `<g fill='${MUTED}' text-anchor='middle'>${xs.map((n) => `<text x='${x(n)}' y='${bottom + 18}'>${n}</text>`).join("")}</g>`,
    `<g fill='${MUTED}' text-anchor='end'>${ys.map((n) => `<text x='${left - 7}' y='${y(n) + 4.5}'>${n}</text>`).join("")}</g>`,
  ];
  return (packing: Packing): Item => {
    const things = thingsOf(packing);
    const drawn = things.map(({ name, rects }) => {
      const area = rects.map(
        (r) => `M${x(r.x)} ${y(r.y)}H${x(r.x + r.dx)}V${y(r.y + r.dy)}H${x(r.x)}z`,
      );
      const [largest] = rects.toSorted((a, b) => b.dx * b.dy - a.dx * a.dy);
      const fit = largest && wide([name]) <= largest.dx * unit - 2 && largest.dy * unit >= 14;
      const words = fit
        ? `<text x='${x(largest.x + largest.dx / 2)}' y='${y(largest.y + largest.dy / 2) + 4.5}' text-anchor='middle'>${escaped(name)}</text>`
        : "";
      return [
        `<path fill='${INK}' fill-opacity='.18' d='${area.join("")}'/>`,
        `<path fill='none' stroke='${INK}' stroke-width='1.5' stroke-linecap='square' d='${outline(
          rects,
        )
          .map(([a, b, c, d]) => `M${x(a)} ${y(b)}L${x(c)} ${y(d)}`)
          .join("")}'/>`,
        words,
      ].join("");
    });
    const [w, e, s, n] = boundsOf([packing]);
    const title = `${count(things.length, "shape")} in ${short(e - w)} by ${short(n - s)}`;
    return picture(
      title,
      svg(right + 12, bottom + ROW, title, [...behind, ...drawn]),
      things.map(({ name, rects }, i) => {
        const parts = rects.map(({ dx, dy }) => `${dx} by ${dy}`).join(" and ");
        return `${name}: ${parts} at ${packing.x[i]}, ${packing.y[i]}`;
      }),
    );
  };
}

type Side = [x1: number, y1: number, x2: number, y2: number];

/** The sides of a shape, without those between two of its rectangles. */
function outline(rects: Rect[]): Side[] {
  const cuts = (ends: (rect: Rect) => number[]) =>
    [...new Set(rects.flatMap(ends))].sort((a, b) => a - b);
  const [xs, ys] = [cuts(({ x, dx }) => [x, x + dx]), cuts(({ y, dy }) => [y, y + dy])];
  const inside = (i: number, j: number) => {
    const [x, y] = [xs[i], ys[j]];
    if (x === undefined || y === undefined) return false;
    return rects.some((r) => r.x <= x && x < r.x + r.dx && r.y <= y && y < r.y + r.dy);
  };
  return xs.flatMap((x, i) =>
    ys.flatMap((y, j): Side[] => {
      const here = inside(i, j);
      return [
        ...(here === inside(i - 1, j) ? [] : [[x, y, x, ys[j + 1] ?? y] satisfies Side]),
        ...(here === inside(i, j - 1) ? [] : [[x, y, xs[i + 1] ?? x, y] satisfies Side]),
      ];
    }),
  );
}

interface Values {
  /** Of the bars that stand together for one label; none where there is one bar for each. */
  seriesLabels: string[] | null;
  dataLabels: string[];
}

/** Bars, or the columns of `vis_column`: lying, their names have room. The first index is the series. */
function values({ seriesLabels, dataLabels }: Values, all: number[][][]) {
  const scale = extent([0, ...all.flat(2)]);
  const { names, more } = rowsOf(dataLabels, 1 + (seriesLabels?.length ?? 0));
  return (data: number[][]): Item => {
    const bar = (label: string, series: number, i: number): Bar => {
      const value = data[series]?.[i] ?? 0;
      return { label, value, words: [short(value)] };
    };
    const rows = names.flatMap((name, i) =>
      seriesLabels
        ? [
            { label: name },
            ...seriesLabels.map((series, j) => ({ ...bar(series, j, i), inner: true })),
          ]
        : [bar(name, 0, i)],
    );
    const title = `${count(data.flat().length, "value")} as bars`;
    return picture(
      title,
      bars(title, [...rows, ...more.map((words) => ({ label: words }))], { scale }),
      dataLabels.map((name, i) => {
        const own = data.map((series, j) => {
          const of = seriesLabels ? `${seriesLabels[j]} ` : "";
          return `${of}${short(series[i] ?? 0)}`;
        });
        return `${name}: ${own.join(", ")}`;
      }),
    );
  };
}

interface Axes {
  seriesLabels: string[];
  xLabel: string;
  yLabel: string;
}
interface Points {
  x: number[];
  y: number[];
}

/** The points of a line or a scatter plot. */
const points =
  ({ xLabel, yLabel }: Axes) =>
  ([series]: Points[]): Item =>
    table(
      [xLabel, yLabel],
      (series?.x ?? []).slice(0, MAX_ROWS).map((x, i) => [x, series?.y[i] ?? null]),
    );

interface Graph {
  type: "graph" | "digraph";
  /** Whether all of the graph is shown, and the solution's part of it stands out. */
  highlight: boolean;
  nodes: string[];
  nodeLabels: string[];
  /** Of each edge, the names of its nodes. */
  from: string[];
  to: string[];
  edgeLabels: string[];
}
/** Which nodes and edges are in the solution. */
interface Part {
  ns: boolean[];
  es: boolean[];
}

/** A graph in words: the page's own graphs have only edges with arrows, and none that stands out. */
function graph(user: Graph) {
  const named = new Map(user.nodes.map((node, i) => [node, user.nodeLabels[i] ?? node]));
  const nodes = [...named.values()];
  const arrow = user.type === "digraph" ? "→" : "–";
  const edges = user.from.map((from, i) => {
    const [a, b] = [from, user.to[i] ?? ""].map((node) => named.get(node) ?? node);
    return `${a} ${arrow} ${b} (${user.edgeLabels[i]})`;
  });
  return ({ ns, es }: Part): Item => {
    const listed = (what: string, all: string[], isIn: boolean[], wanted: boolean) => {
      const some = all.filter((_, i) => isIn[i] === wanted);
      return some.length > 0 ? [`${what}: ${some.join(", ")}`] : [];
    };
    const lines = [
      "The graph of the solution, in words:",
      ...listed("Nodes", nodes, ns, true),
      ...listed("Edges", edges, es, true),
      ...(user.highlight
        ? [
            ...listed("Nodes that are not in it", nodes, ns, false),
            ...listed("Edges that are not in it", edges, es, false),
          ]
        : []),
    ];
    return note(lines.join("\n"));
  };
}

/** By the type that `ide/vis.mzn` gives a drawing: what makes an item of each solution, on one scale for all. */
const OF_ONE: Record<string, (user: never, all: never[]) => (data: never) => Item> = {
  gantt,
  "geost-2d": boxes,
  bar: values,
  column: values,
  line: points,
  scatter: points,
  graph,
  digraph: graph,
};

/** The same for what grows with each solution: one item of all. */
const OF_ALL: Record<string, (user: Axes, all: Moment[]) => Item> = {
  "line-time": ({ seriesLabels }, all) =>
    table(
      ["Seconds", ...seriesLabels],
      all.map(({ time, data }) => [time / 1000, ...(data as number[])]),
    ),
  "scatter-cumulative": ({ seriesLabels, xLabel, yLabel }, all) =>
    table(
      ["Series", xLabel, yLabel],
      all
        .flatMap(({ data }) =>
          (data as { x: number; y: number }[]).map(({ x, y }, i) => [
            cell(seriesLabels[i] ?? ""),
            x,
            y,
          ]),
        )
        .slice(0, MAX_ROWS),
    ),
};

/** A drawing of some solutions, of which there is one at least. */
export interface Drawn {
  /** The last solution, or all of them where they make one picture. */
  item: Item;
  /** An item for each solution, all on the same scale. */
  each?: () => Item[];
}

export function drawn({ url, userData }: Drawing, all: Moment[]): Drawn {
  if (!url.startsWith("std/ide/")) {
    const words = `The model draws with a page of its own, ${url}. Only MiniZinc's IDE opens one.`;
    return { item: note(words) };
  }
  const type = String(Object(userData).type);
  try {
    const [ofOne, ofAll] = [OF_ONE[type], OF_ALL[type]];
    if (ofAll) return { item: ofAll(userData as Axes, all) };
    // The data have the shape that `ide/vis.mzn` gives them for this type.
    const data = all.map((moment) => moment.data) as never[];
    if (ofOne) {
      const item = ofOne(userData as never, data.slice(-1))(data.at(-1) as never);
      return { item, each: () => data.map(ofOne(userData as never, data)) };
    }
  } catch {
    // A model may name a page of the library itself, with data of another shape.
  }
  return { item: note(`The data that the model gives ${url} are not drawn here.`) };
}
