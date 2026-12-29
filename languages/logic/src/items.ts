/** The items the server answers with (the framework's docs/protocol.md §5.3), and the diagnostics of a failure. */
import type { Item, Range, Tree } from "@paidia/protocol";
import type { Diagnostic } from "@paidia/worker";
import { type Doc, rangeOf } from "./document.ts";
import {
  attempt,
  callText,
  descriptionOf,
  Failure,
  type Kripke,
  type Structure,
  withFont,
} from "./wasm.ts";

export const KIND = {
  text: "text/plain",
  code: "application/vnd.playground.code+json",
  tree: "application/vnd.playground.tree+json",
  graph: "application/vnd.playground.graph+json",
  table: "application/vnd.playground.table+json",
  diagnostics: "application/vnd.playground.diagnostics+json",
  svg: "image/svg+xml",
} as const;

/** A line of plain text, which ends with a newline: consecutive texts are lines. */
export const text = (data: string, id?: string): Item => ({
  kind: KIND.text,
  data: data.endsWith("\n") ? data : `${data}\n`,
  ...(id ? { id, op: "replace" } : {}),
});

export const code = (data: string, language = "text", id?: string): Item => ({
  kind: KIND.code,
  data: { language, text: data },
  ...(id ? { id, op: "replace" } : {}),
});

/** The formats of an exported proof: what each is called, and the language that colours it. */
const FORMATS = {
  text: { name: "Text", language: "text" },
  latex: { name: "LaTeX", language: "text" },
  typst: { name: "Typst", language: "typst" },
  rocq: { name: "Rocq", language: "rocq" },
} as const;

/** The libraries beside Rocq's own that a file asks for, by what its imports start with. */
const ROCQ_LIBRARIES: [mark: string, needs: string][] = [
  ["From NanoYalla ", "the library NanoYalla, from github.com/ComputerAidedLL/click-and-collect"],
  ["From Deduxit.", "the library rocq-deduxit, from github.com/deduxit/rocq-deduxit"],
];

/** A proof in each format, under the format's name; one that deduxit cannot write says why. */
export const exported = (
  formats: readonly (keyof typeof FORMATS)[],
  write: (format: string) => string,
): Item[] =>
  formats.flatMap((format) => {
    const { name, language } = FORMATS[format];
    const file = attempt(() => callText(() => write(format)));
    if (file instanceof Failure) return [text(`No ${name} file: ${file.message}`)];
    const needs = ROCQ_LIBRARIES.filter(([mark]) => file.includes(mark)).map(([, what]) => what);
    return [
      text(`${name}${needs.length > 0 ? `, which needs ${needs.join(" and ")}` : ""}:`),
      code(file, language, `export-${format}`),
    ];
  });

/** A drawing. Its description repeats it in words, so it is the item's `text`, which a screen reader gets. */
export const svg = (data: string, id?: string): Item => ({
  kind: KIND.svg,
  data: withFont(data),
  text: descriptionOf(data),
  ...(id ? { id, op: "replace" } : {}),
});

export const tree = (data: Tree, extra: Partial<Item> = {}): Item => ({
  kind: KIND.tree,
  data,
  ...extra,
});

export const table = (
  columns: string[],
  rows: (string | number | boolean | null)[][],
  id?: string,
): Item => ({
  kind: KIND.table,
  data: { columns, rows },
  ...(id ? { id, op: "replace" } : {}),
});

/** The error of a call as a diagnostic on the text it read. */
export function diagnosticOf(failure: Failure, doc: Doc): Diagnostic {
  const span = failure.span;
  const end = doc.source.length;
  const range: Range = span
    ? rangeOf(
        doc.source,
        Math.min(span.start, end),
        Math.min(Math.max(span.end, span.start + 1), end),
      )
    : rangeOf(doc.source, 0, Math.min(end, doc.source.split("\n")[0]?.length ?? 0));
  return {
    range,
    severity: 1,
    source: "deduxit",
    code: failure.code,
    message: failure.message.replace(/^cannot parse the sequent: /, ""),
  };
}

/** The items that say an input failed: the message, and the diagnostic in the editor. */
export function failureItems(failure: Failure, doc: Doc): Item[] {
  return [
    text(`error: ${failure.message}`),
    { kind: KIND.diagnostics, data: [diagnosticOf(failure, doc)] },
  ];
}

/**
 * What an output that Run produces besides `run` shows for a cell deduxit
 * refused: the diagnostics alone, since the verdict says the error (D56).
 */
export function diagnosticsOf(failure: Failure, doc: Doc): Item[] {
  return [{ kind: KIND.diagnostics, data: [diagnosticOf(failure, doc)] }];
}

/**
 * A Kripke model as a graph, below what the graph does not say. A description of deduxit's is the meaning of an
 * arrow, a line for each world, and what the model shows; the worlds are the graph.
 */
export function kripkeItems(model: Kripke, description: string): Item[] {
  const lines = description.split("\n");
  const said = lines.filter((_, i) => i === 0 || i === lines.length - 1).join("\n");
  const label = (i: number, atoms: string[]) =>
    `w${i}${i === model.world ? ", the model's world," : ""} forces ${atoms.join(", ") || "nothing"}`;
  const nodes = model.worlds.map((w, i) => ({
    id: `w${i}`,
    label: label(i, w.atoms),
    ...(i === model.world ? { kind: "root" } : {}),
  }));
  const edges = model.worlds.flatMap((w, i) =>
    (w.arrows ?? []).map((to) => ({ from: `w${i}`, to: `w${to}` })),
  );
  return [
    ...(said ? [text(said)] : []),
    { kind: KIND.graph, data: { nodes, edges, layout: "layered" } },
  ];
}

/** A finite structure as a table: each symbol and what it means. */
export function structureItems(structure: Structure): Item[] {
  const { size } = structure;
  const elements = size > 4 ? `0, 1, …, ${size - 1}` : [...Array(size).keys()].join(", ");
  const rows: (string | number)[][] = [["domain", `{${elements}}`]];
  for (const c of structure.constants ?? []) rows.push(["constant", JSON.stringify(c)]);
  for (const f of structure.functions ?? []) rows.push(["function", JSON.stringify(f)]);
  for (const [name, tuples] of structure.predicates ?? [])
    rows.push([name, tuples.length === 0 ? "∅" : tuples.map((t) => `(${t.join(", ")})`).join(" ")]);
  return [table(["symbol", "interpretation"], rows)];
}
