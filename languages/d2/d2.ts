/**
 * D2's WebAssembly, whose functions take and give JSON, and what the page shows of its answers: a board
 * as an SVG in the page's colours, the board in words, and the places in the text that name a shape.
 */
import {
  offsetAt,
  type PictureArea,
  type Position,
  positionAt,
  type Range,
} from "@paidia/protocol";
import type { Diagnostic, TextDocument } from "@paidia/worker";
import { areasOf } from "../areas.ts";
import { escaped, inFile } from "../beside.ts";
import { described } from "../described.ts";
import { count } from "../show.ts";

type Layout = "dagre" | "elk" | "tala";

interface Shape {
  id: string;
  type: string;
  label: string;
  tooltip?: string;
  pos: { x: number; y: number };
  width: number;
  height: number;
  columns?: { name: { label: string }; type: { label: string }; constraint?: string[] | null }[];
  fields?: { name: string; type: string }[];
  methods?: { name: string; return: string }[];
}
interface Connection {
  src: string;
  dst: string;
  srcArrow: string;
  dstArrow: string;
  label: string;
}
interface Named {
  key?: { path: Record<string, { range: string }>[] };
  key_path_index: number;
}
/** A board has others in it: its layers, scenarios and steps. */
type Nested<T> = T & Partial<Record<"layers" | "scenarios" | "steps", Nested<T>[]>>;
type Diagram = Nested<{
  name: string;
  isFolderOnly?: boolean;
  root: Shape;
  shapes: Shape[];
  connections: Connection[];
}>;
/** The same boards before the layout: only here a shape has its places in the text. */
type Graph = Nested<{ objects?: { references?: Named[] }[] }>;

export interface Compiled {
  diagram: Diagram;
  graph: Graph;
  renderOptions: Record<string, unknown>;
}
interface Report {
  diagnostics: {
    severity: "error" | "warning";
    file?: string;
    line?: number;
    column?: number;
    end_line?: number;
    end_column?: number;
    message: string;
  }[];
}
interface Completions {
  items: { label: string; detail: string; insertText: string; kind: number }[];
}

type Api = Record<string, (...given: unknown[]) => Promise<string> | string>;
declare const Go: new () => {
  importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
};

/** The document's name in D2's own files, beside which are those of the page. */
const MAIN = "index";

export async function start(source: Response | Promise<Response>) {
  const go = new Go();
  const { instance } = await WebAssembly.instantiateStreaming(source, go.importObject);
  const scope = globalThis as unknown as { d2: Api; onWasmInitialized(): void };
  const api = await new Promise<Api>((resolve, reject) => {
    scope.onWasmInitialized = () => resolve(scope.d2);
    go.run(instance).then(() => reject(new Error("D2 ended before it was ready")), reject);
  });
  const ask = async <T>(name: string, ...given: unknown[]): Promise<T> => {
    const { data, error } = JSON.parse((await api[name]?.(...given)) ?? "{}");
    if (error) throw new Error(error.message);
    return data;
  };
  const request = ({ text, files }: TextDocument, options: object) =>
    JSON.stringify({
      fs: { ...Object.fromEntries(files.map((file) => [file.name, file.text])), [MAIN]: text },
      options,
    });
  return {
    version: await ask<string>("version"),
    check: (document: TextDocument, layout?: Layout) =>
      ask<Report>("validate", request(document, { layout })),
    compile: (document: TextDocument, layout?: Layout) =>
      ask<Compiled>("compile", request(document, { layout, pad: 8, scale: 1, noXMLTag: true })),
    /** The SVG of one board, without the ones inside of it. */
    render: async (diagram: Diagram, options: Compiled["renderOptions"], title: string) => {
      const base64 = await ask<string>(
        "render",
        JSON.stringify({ diagram, options: { ...options, title } }),
      );
      return new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
    },
    format: (text: string) => ask<string>("format", text),
    completions: ({ text }: TextDocument, { line, character }: Position) =>
      ask<Completions>("getCompletions", text, line, character),
  };
}

/** The report as diagnostics of the document; what is wrong in a file beside it stands where that is named. */
export function diagnostics(document: TextDocument, { diagnostics: all }: Report): Diagnostic[] {
  const files = new Set(all.map(({ file = MAIN }) => file).filter((file) => file !== MAIN));
  return [
    ...all
      .filter(({ file = MAIN }) => file === MAIN)
      .map(({ severity, message, line = 1, column = 1, end_line = line, end_column }) => ({
        severity: severity === "error" ? (1 as const) : (2 as const),
        source: "D2",
        message,
        range: {
          start: { line: line - 1, character: column - 1 },
          end: { line: end_line - 1, character: (end_column ?? column + 1) - 1 },
        },
      })),
    ...[...files].map((file) => {
      const naming = new RegExp(`@"?(?:\\./)?(${escaped(file.replace(/\.d2$/, ""))})`);
      const mistakes = all.filter((one) => one.file === file);
      return inFile(document, file, naming, mistakes, "D2", /#.*/g);
    }),
  ];
}

interface Board {
  /** The names of the boards around it and its own: none for the whole text's. */
  path: string[];
  diagram: Diagram;
  graph: Graph | undefined;
}

/** The boards that show something, each before the ones inside of it. */
export function boards(diagram: Diagram, graph?: Graph, path: string[] = []): Board[] {
  const inner = (["layers", "scenarios", "steps"] as const).flatMap((kind) =>
    (diagram[kind] ?? []).flatMap((board, i) =>
      boards(board, graph?.[kind]?.[i], [...path, board.name]),
    ),
  );
  const own = diagram.isFolderOnly || diagram.shapes.length === 0;
  return own ? inner : [{ path, diagram, graph }, ...inner];
}

/** For each shape of a board, the places in the text that name it: `index,0:4:4-0:9:9` is line, column, offset. */
const placesOf = ({ graph }: Board): [start: number, end: number][][] =>
  (graph?.objects ?? []).map(({ references = [] }) =>
    references.flatMap(({ key, key_path_index: at }) => {
      const { range = "" } = Object.values(key?.path[at] ?? {})[0] ?? {};
      const [, start, end] = /^index,\d+:\d+:(\d+)-\d+:\d+:(\d+)$/.exec(range) ?? [];
      return start === undefined ? [] : [[Number(start), Number(end)] as [number, number]];
    }),
  );

const rangesIn = (text: string, places: [start: number, end: number][]): Range[] =>
  [...new Map(places)].map(([start, end]) => ({
    start: positionAt(text, start),
    end: positionAt(text, end),
  }));

const called = ({ id, label, tooltip }: Shape) =>
  [id, label === id.split(".").at(-1) ? "" : label, tooltip]
    .map((words) => words?.trim())
    .filter(Boolean)
    .join(": ");

/** Where each shape stands in the drawing, and in the text. */
export function shapesIn(svg: string, board: Board, text: string): PictureArea[] {
  // The drawing is an <svg> in another one, which begins at 0.
  const [, left = 0, top = 0] = /<svg class=[^>]* viewBox="(\S+) (\S+)/.exec(svg) ?? [];
  const places = placesOf(board);
  return areasOf(
    board.diagram.shapes.map((shape, i) => ({
      box: [shape.pos.x - Number(left), shape.pos.y - Number(top), shape.width, shape.height],
      ranges: rangesIn(text, places[i] ?? []),
      label: called(shape),
    })),
  );
}

/** The places that name the shape that the cursor is on, in the first board that has it. */
export function sameShape({ diagram, graph }: Compiled, text: string, cursor: Position): Range[] {
  const at = offsetAt(text, cursor);
  const places = boards(diagram, graph)
    .flatMap(placesOf)
    .find((all) => all.some(([start, end]) => start <= at && at <= end));
  return rangesIn(text, places ?? []);
}

const GROUND = "var(--pg-bg, #fff)";
const text = (percent: number) => `color-mix(in srgb, currentColor ${percent}%, ${GROUND})`;
const ACCENT = "var(--pg-accent, #0d32b2)";
const tint = (percent: number) => `color-mix(in srgb, ${ACCENT} ${percent}%, ${GROUND})`;
/** The colours of D2's first theme, and the page's in their place. */
const COLOURS: Record<string, string> = {
  "#0A0F25": "currentColor",
  "#676C7E": text(75),
  "#9499AB": text(60),
  "#CFD2DD": text(30),
  "#DEE1EB": text(18),
  "#EEF1F8": text(8),
  "#FFFFFF": GROUND,
  "#0D32B2": ACCENT,
  "#4A6FF3": ACCENT,
  "#E3E9FD": tint(14),
  "#EDF0FD": tint(10),
  "#F7F8FE": tint(5),
};
/** White letters are on the head of a table or on a number's disc: both have the accent, which has a colour for them. */
const ON_ACCENT = `.class_header{fill:${ACCENT}!important}text.fill-N7{fill:var(--pg-accent-fg, #fff)!important}`;
/** A colour that the text gives to a shape or a line, in D2's JSON. */
const OWN = /"(?:fill|stroke|color)":"(?!(?:[NB]\d|A[AB]\d|transparent|none|)")/;

/**
 * D2's SVG as the page shows it. The colours of D2's first theme, all in its style sheet, become those of the page. A diagram
 * with colours of its own, or with another theme, stays as D2 draws it, on its own ground, because they were
 * chosen for that.
 */
export function onPage(
  svg: string,
  { diagram }: Board,
  { themeID }: Compiled["renderOptions"],
): string {
  const { root, shapes, connections } = diagram;
  const plain = !themeID && !OWN.test(JSON.stringify([root, shapes, connections]));
  // D2 gives each word its place by its fonts' widths. A browser may round those to whole pixels, unless told not to.
  const exact = svg.replace("<svg ", '<svg text-rendering="geometricPrecision" ');
  if (!plain) return exact;
  return exact.replace(/<style>([\s\S]*?)<\/style>/, (_, css: string) => {
    const colours = css.replace(/#[0-9A-F]{6}\b/g, (colour) => COLOURS[colour] ?? colour);
    return `<style>${colours}${ON_ACCENT}</style>`;
  });
}

const ARROWS = new Map([
  ["false true", "->"],
  ["true false", "<-"],
  ["true true", "<->"],
]);

/** The board for whoever does not see it: a title, then its shapes and connections a line each. */
export function inWords({ diagram }: Board): { title: string; text: string } {
  const { shapes } = diagram;
  const ids = new Set(shapes.map(({ id }) => id));
  // The line of life of an actor in a sequence diagram ends at no shape.
  const connections = diagram.connections.filter(({ dst }) => ids.has(dst));
  const size = `${count(shapes.length, "shape")} and ${count(connections.length, "connection")}`;
  const title = `A diagram with ${size}`;
  const lines = [
    ...shapes.flatMap((shape) => {
      const { id, type, columns, fields, methods } = shape;
      const kind = type === "rectangle" || !type ? "" : ` (${type})`;
      return [
        `${id}${kind}${called(shape).slice(id.length)}`,
        ...(columns ?? []).map(
          ({ name, type, constraint }) =>
            `  ${[name.label, type.label, ...(constraint ?? [])].join(" ")}`,
        ),
        ...(fields ?? []).map(({ name, type }) => `  ${name} ${type}`),
        ...(methods ?? []).map((method) => `  ${method.name} ${method.return}`),
      ];
    }),
    ...connections.map(({ src, dst, srcArrow, dstArrow, label }) => {
      const arrow = ARROWS.get(`${srcArrow !== "none"} ${dstArrow !== "none"}`) ?? "--";
      return `${src} ${arrow} ${dst}${label ? `: ${label}` : ""}`;
    }),
  ];
  return { title, text: described(title, lines) };
}
