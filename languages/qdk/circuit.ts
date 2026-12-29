/**
 * A program's circuit: Microsoft's own drawing of it, and its gates in a table, both linked to the places in
 * the code. The drawing is made for a page and writes elements; `Element` below stands in for them, and
 * gives the text of the image.
 */
import type { Item, PictureArea, Range } from "@paidia/protocol";
import type { TextDocument } from "@paidia/worker";
import type { Circuit, Gate, Wire } from "qsharp-lang/lib/web/qsc_wasm.js";
import { Sqore } from "qsharp-lang/ux/circuit-vis/sqore.ts";
import { findOperation } from "qsharp-lang/ux/circuit-vis/utils.ts";
import sheet from "qsharp-lang/ux/qsharp-circuit.css?inline";
import { areasOf } from "../areas.ts";
import { escaped } from "./chart.ts";
import { type Kit, fileOf, programOf, thrown } from "./engine.ts";

/** Turns of a loop that are drawn: the kit leaves out those between. */
const MAX_TURNS = 4;

/** As much of an element as the drawing uses. */
class Element {
  readonly #tag: string;
  readonly #attributes = new Map<string, string>();
  #children: (Element | string)[] = [];
  readonly style = {};
  readonly classList = {
    add: (name: string) =>
      this.setAttribute("class", `${this.getAttribute("class") ?? ""} ${name}`.trim()),
  };
  constructor(tag: string) {
    this.#tag = tag;
  }
  setAttribute(name: string, value: unknown) {
    this.#attributes.set(name, String(value));
  }
  getAttribute(name: string) {
    return this.#attributes.get(name) ?? null;
  }
  appendChild(child: Element | string) {
    this.#children.push(child);
    return child;
  }
  prepend(child: Element | string) {
    this.#children.unshift(child);
  }
  get textContent(): string {
    return this.#children.map((c) => (typeof c === "string" ? c : c.textContent)).join("");
  }
  set textContent(text: string) {
    this.#children = [text];
  }
  /** `text` or `.class`. */
  querySelectorAll(selector: string): Element[] {
    const is = (element: Element) =>
      selector.startsWith(".")
        ? element.getAttribute("class")?.split(" ").includes(selector.slice(1))
        : element.#tag === selector;
    return this.#children.flatMap((c) =>
      typeof c === "string" ? [] : [...(is(c) ? [c] : []), ...c.querySelectorAll(selector)],
    );
  }
  querySelector(selector: string) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  toString(): string {
    const attributes = [...this.#attributes].map(([name, value]) => ` ${name}="${escaped(value)}"`);
    const inner = this.#children.map((c) => (typeof c === "string" ? escaped(c) : `${c}`)).join("");
    return `<${this.#tag}${attributes.join("")}>${inner}</${this.#tag}>`;
  }
}

/**
 * What Microsoft's sheet asks of the page around it: the colours, with others for a page that has none, and
 * no buttons to open a box.
 */
const [FG, BG] = ["currentColor", "var(--pg-bg, #fff)"];
const tint = (color: string) => `color-mix(in srgb, ${color} 22%, ${BG})`;
const COLOURS = Object.entries({
  "main-color": FG,
  "main-background": BG,
  "qdk-circuit-unitary-fill": tint("var(--pg-accent, #0b6fb8)"),
  "qdk-circuit-measure-fill": tint("var(--pg-error, #c62828)"),
  "qdk-circuit-ket-fill": tint("var(--pg-ok, #2e7d32)"),
  "qdk-circuit-unitary-text": FG,
  "qdk-circuit-measure-text": FG,
  "qdk-circuit-ket-text": FG,
}).map(([name, color]) => `--${name}:${color}`);
const STYLE = `<style>:root{${COLOURS.join(";")}}${sheet}.gate-control{display:none}</style>`;

/** What Microsoft's picture leaves empty at its top. */
const ABOVE = 40;

interface Drawing {
  data: string;
  /** The gates that are drawn, and the boxes around some, each with its place in the picture. */
  gates: { gate: Gate; box: PictureArea["box"] }[];
}

/** What is around all lines, circles and boxes of a gate. */
function boxOf(gate: Element): PictureArea["box"] {
  const corners = (tag: string, of: (value: (name: string) => number) => number[]) =>
    gate.querySelectorAll(tag).map((e) => of((name) => Number(e.getAttribute(name))));
  const all = [
    ...corners("rect", (v) => [v("x"), v("y"), v("x") + v("width"), v("y") + v("height")]),
    ...corners("circle", (v) => [
      ...[v("cx") - v("r"), v("cy") - v("r"), v("cx") + v("r"), v("cy") + v("r")],
    ]),
    ...corners("line", (v) => [v("x1"), v("y1"), v("x2"), v("y2")]),
  ];
  const [x, y] = [0, 1].map((side) => all.flatMap((c) => [c[side] ?? 0, c[side + 2] ?? 0]));
  const [left, top] = [Math.min(...(x ?? [])), Math.min(...(y ?? []))];
  return [left, top, Math.max(...(x ?? [])) - left, Math.max(...(y ?? [])) - top];
}

function draw(circuit: Circuit, title: string, open: boolean): Drawing {
  const page = {
    createElementNS: (_: string, tag: string) => new Element(tag),
    createTextNode: (text: string) => text,
    documentElement: { style: { setProperty() {} } },
  };
  Object.assign(globalThis, { document: page });
  const container = new Element("div");
  new Sqore({ version: 2, circuits: [circuit] }, { renderDepth: open ? 99 : 0 }).draw(container);
  const svg = container.querySelector("svg") ?? container;
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  svg.classList.add("qs-circuit");
  // The picture ends below its lowest wire or box.
  const end = [...svg.querySelectorAll("line"), ...svg.querySelectorAll("rect")]
    .map((e) => ["y2", "y", "height"].map((name) => Number(e.getAttribute(name))))
    .reduce((most, [wire = 0, top = 0, high = 0]) => Math.max(most, wire, top + high), 0);
  const height = end + 6 - ABOVE;
  svg.setAttribute("height", height);
  svg.setAttribute("viewBox", `0 ${ABOVE} ${svg.getAttribute("width")} ${height}`);
  return {
    data: `${svg}`.replace(">", `><title>${escaped(title)}</title>${STYLE}`),
    gates: svg.querySelectorAll(".gate").flatMap((drawn) => {
      const gate = findOperation(circuit.componentGrid, drawn.getAttribute("data-location"));
      return gate ? [{ gate, box: boxOf(drawn) }] : [];
    }),
  };
}

/** The gates from left to right, those in boxes in their boxes' place, with what an `if` around them asks. */
const gates = (grid: Circuit["componentGrid"], asked: Wire[] = []): Gate[] =>
  grid
    .flatMap((column) => column.components)
    .flatMap((gate) => {
      const { children = [], isConditional, controls = [] } = gate;
      if (children.length > 0)
        return gates(children, isConditional ? [...asked, ...controls] : asked);
      // The turns of a loop that the kit left out.
      return gate.gate === "..." ? [] : [{ ...gate, controls: [...asked, ...controls] }];
    });

const nameOf = ({ kind, gate, args = [], isAdjoint }: Gate) => {
  if (kind === "measurement") return "measure";
  if (kind === "ket") return "reset";
  return `${gate}${isAdjoint ? "†" : ""}${args.length > 0 ? `(${args.join(", ")})` : ""}`;
};

/** The statement that starts at a place, as far as its line goes. */
function rangeOf({ metadata }: Gate, file: string, lines: string[]): Range | null {
  const at = metadata?.source;
  if (at?.file !== file) return null;
  const [statement = ""] = lines[at.line]?.slice(at.column).match(/^[^;]*;?/) ?? [];
  return {
    start: { line: at.line, character: at.column },
    end: { line: at.line, character: at.column + statement.trimEnd().length },
  };
}

/** The circuit of the program as a machine would run it; else that of one run. Throws the kit's errors. */
function read(start: () => Kit, document: TextDocument): { circuit: Circuit; one: boolean } {
  const get = (generationMethod: "static" | "simulate") =>
    start().get_circuit(
      programOf(
        document,
        document.text,
        generationMethod === "static" ? "adaptive_rif" : "unrestricted",
      ),
      undefined,
      {
        generationMethod,
        // Asked for, and without effect: only what stands in no box counts, and the program is one.
        maxOperations: 1000,
        maxLoopIterations: MAX_TURNS,
        sourceLocations: true,
        groupByScope: true,
      },
    );
  try {
    return { circuit: get("static"), one: false };
  } catch (error) {
    // What no machine of today can do, the simulator can. An error of the program is one there too.
    thrown(error);
    return { circuit: get("simulate"), one: true };
  }
}

export function circuitItems(start: () => Kit, document: TextDocument, open: boolean): Item[] {
  const { circuit, one } = read(start, document);
  // The box of the program itself says nothing.
  const [first, ...rest] = circuit.componentGrid.flatMap((column) => column.components);
  const grid = first?.children && rest.length === 0 ? first.children : circuit.componentGrid;
  const all = gates(grid);
  const qubits = circuit.qubits.length;
  const title = `A circuit of ${qubits} qubit${qubits === 1 ? "" : "s"}: ${all.map(nameOf).join(", ")}`;
  const lines = document.text.split("\n");
  const wires = (of: Wire[] = []) =>
    of.map((w) => (w.result === undefined ? `${w.qubit}` : `the result of ${w.qubit}`)).join(", ");
  const place = (gate: Gate) => rangeOf(gate, fileOf(document), lines);
  const picture = draw({ ...circuit, componentGrid: grid }, title.slice(0, 300), open);
  return [
    ...(one ? [{ kind: "text/plain", data: "This is the circuit of one run.\n" }] : []),
    {
      kind: "image/svg+xml",
      data: picture.data,
      areas: areasOf(
        picture.gates.map(({ gate, box }) => ({
          ...{ box, label: nameOf(gate) },
          ranges: [place(gate) ?? []].flat(),
        })),
      ),
    },
    {
      kind: "application/vnd.playground.table+json",
      data: {
        columns: ["Gate", "Qubits", "Controlled by"],
        rows: all.map((g) => [nameOf(g), wires(g.qubits ?? g.targets), wires(g.controls)]),
        ranges: all.map(place),
      },
    },
  ];
}
