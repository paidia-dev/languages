/**
 * The worker of the ink package: the language server and the outputs. inkjs reads the story, says what is
 * wrong, and plays it.
 *
 * A play is kept in the page alone. Each button holds the choices that lead to where it goes, and the
 * worker plays the story from its start to there. So a button works after a restart too, and one step back
 * is a play without the last choice.
 */
import type { Item } from "@paidia/protocol";
import { type Diagnostic, type Position, serve } from "@paidia/worker";
import type { Parsed } from "inkjs/full";
import { count, note } from "../show.ts";
import { isFlow, mapOf, nodes, pathOf } from "./map.ts";
import { play, type Reading, rangeOf, read } from "./story.ts";

declare const __INKJS_VERSION__: string;

const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";
const TABLE = "application/vnd.playground.table+json";

/** Where a play stands. */
interface Standing {
  /** The choices taken, each by its place among those open then. */
  picks: number[];
  /** Where chance begins. Run always takes the same, so that a page shows what its author saw. */
  seed: number;
  /** How many lines the page shows. */
  shown: number;
}
const START: Standing = { picks: [], seed: 42, shown: 0 };

function standing(args: unknown): Standing {
  const { picks, seed, shown } = (args ?? {}) as Partial<Standing>;
  return {
    picks: Array.isArray(picks) ? picks.map(Number) : START.picks,
    seed: Number.isInteger(seed) ? (seed as number) : START.seed,
    shown: Number.isInteger(shown) ? (shown as number) : START.shown,
  };
}

/** The most buttons that an item may have, and the longest title of one. */
const BUTTONS = 64;
const TITLE = 100;
const titled = (text: string) =>
  text.length > TITLE ? `${text.slice(0, TITLE - 1).replace(/[\ud800-\udbff]$/, "")}…` : text;

/** A value as ink writes it. */
function written(value: unknown): string | number | boolean {
  if (typeof value === "string") return `"${value}"`;
  if (typeof value === "number" || typeof value === "boolean") return value;
  // A list is a map; what else there is, is the path of a divert.
  return value instanceof Map ? `(${value})` : `-> ${value}`;
}

function variables({ parsed }: Reading, value: (name: string) => unknown): Item[] {
  const declared = [...(parsed?.variableDeclarations ?? [])];
  if (declared.length === 0) return [];
  const data = {
    columns: ["Variable", "Value"],
    rows: declared.map(([name]) => [name, written(value(name))]),
    ranges: declared.map(([, node]) => rangeOf(node.debugMetadata) ?? null),
  };
  return [{ kind: TABLE, data, id: "variables" }];
}

const failed = (faults: Diagnostic[]) => faults.some((f) => f.severity === 1);

/** The story up to where it stands: its lines, the open choices as buttons, and the variables. */
function told(reading: Reading, at: Standing) {
  const { picks, seed, shown } = at;
  if (!reading.story)
    return { status: "error" as const, items: [{ kind: DIAGNOSTICS, data: reading.faults }] };
  const played = play(reading, picks, seed);
  if (!played) {
    const gone = note("This choice is not in the story any more. Run it again.", "place");
    return { status: "error" as const, items: [gone] };
  }
  const { lines, taken, choices, faults, value } = played;
  const to = (title: string, id: string, next: number[], chance = seed) => ({
    ...{ id, title: titled(title) },
    args: { picks: next, seed: chance, shown: lines.length } satisfies Standing,
  });
  const open = choices
    .slice(0, BUTTONS)
    .map((text, i) => to(text || "(a choice without a text)", "choose", [...picks, i]));
  const again = [
    ...(picks.length > 0 ? [to("Back", "back", picks.slice(0, -1))] : []),
    to("Start again", "start", [], 1 + Math.floor(Math.random() * 1e6)),
  ];
  const items: Item[] = lines.map(({ text, range }, i) => ({
    ...{ kind: "text/plain", data: `${text}\n`, id: `line-${i}`, op: "replace" as const },
    ...(range ? { source: range } : {}),
    ...(i === lines.length - 1 && open.length > 0 ? { actions: open } : {}),
  }));
  const gone = (id: string): Item => ({ kind: "text/plain", data: "", id, op: "clear" });
  if (open.length > 0 && lines.length === 0)
    items.push({ kind: "text/plain", data: "(no text yet)\n", id: "choices", actions: open });
  if (faults.length > 0) items.push({ kind: DIAGNOSTICS, data: faults, id: "faults" });
  const ended = open.length === 0 && !failed(faults);
  if (ended || picks.length > 0) {
    const said = [
      ...(ended ? ["The end."] : []),
      ...(taken === undefined ? [] : [`${count(picks.length, "choice")} made, the last: ${taken}`]),
    ];
    items.push({ kind: "text/plain", data: `${said.join(" ")}\n`, id: "place", actions: again });
  }
  items.push(...variables(reading, value));
  return {
    status: failed(faults) ? ("error" as const) : ("ok" as const),
    items: [
      // What stands below the lines, and the lines that this play has not.
      ...(shown > 0 ? ["choices", "faults", "place", "variables"].map(gone) : []),
      ...Array.from({ length: Math.max(shown - lines.length, 0) }, (_, i) =>
        gone(`line-${lines.length + i}`),
      ),
      ...items,
    ],
  };
}

/** The smallest divert or name at a position, and what it stands for: a knot, a stitch, a label, a variable. */
function meant({ parsed }: Reading, { line, character }: Position): Parsed | undefined {
  if (!parsed) return undefined;
  const at = [...nodes(parsed)].findLast((node) => {
    if (node.typeName !== "Divert" && !node.typeName.startsWith("ref")) return false;
    const range = node.hasOwnDebugMetadata ? rangeOf(node.debugMetadata) : undefined;
    if (range?.start.line !== line) return false;
    return range.start.character <= character && character <= range.end.character;
  });
  if (!at) return undefined;
  if (at.targetContent) return at.targetContent;
  const name = at.name ?? String(at.target ?? "").replace("-> ", "");
  for (let flow: Parsed | null = at; flow; flow = flow.parent) {
    const declared = flow.variableDeclarations?.get(name);
    if (declared) return declared;
  }
  return [...nodes(parsed)].find((node) => isFlow(node) && pathOf(node) === name);
}

/** The first lines of a knot, or the declaration of a variable. */
const SHOWN = 6;

serve({
  name: "ink",
  version: __INKJS_VERSION__,
  capabilities: { completionProvider: { triggerCharacters: [">", "{"] } },
  diagnose: (document) => read(document).faults,
  hover: (document, position) => {
    const place = meant(read(document), position)?.debugMetadata;
    if (!place) return null;
    const { startLineNumber: from, endLineNumber: to, fileName } = place;
    const { text } = document.files.find(({ name }) => name === fileName) ?? document;
    const rows = text.split("\n").slice(from - 1, Math.max(to - 1, from));
    const more = rows.length > SHOWN ? "\n…" : "";
    return `\`\`\`ink\n${rows.slice(0, SHOWN).join("\n").trimEnd()}${more}\n\`\`\``;
  },
  /** After an arrow where the story can go; in logic the variables, the knots and the functions. */
  completion: (document, { line, character }) => {
    const { parsed } = read(document);
    const before = (document.text.split("\n")[line] ?? "").slice(0, character);
    const way = /(?:->|<-)\s*[\p{L}\p{N}_.]*$/u.test(before);
    if (!parsed || (!way && !/^\s*~|\{[^}]*$/.test(before))) return [];
    const flows = [...nodes(parsed)].filter(isFlow);
    const places = flows
      .filter((flow) => !way || flow.typeName !== "Function")
      .map((flow) => ({ label: pathOf(flow), kind: flow.typeName === "Function" ? 3 : 18 }));
    if (way) return [...places, { label: "END", kind: 14 }, { label: "DONE", kind: 14 }];
    const named = [...(parsed.variableDeclarations?.keys() ?? [])];
    return [...named.map((label) => ({ label, kind: 6 })), ...places];
  },
  requests: {
    "textDocument/definition": ({ position }, _signal, document) => {
      const node = meant(read(document), position);
      const range = rangeOf(node?.identifier?.debugMetadata ?? node?.debugMetadata);
      return range ? { uri: document.uri, range } : null;
    },
  },
  // Each play goes from the start to its end without a wait.
  sideBySide: ["story", "map"],
  produce: {
    story: ({ document, args }) => told(read(document), standing(args)),
    map: ({ document }) => {
      const { parsed, story, stats, faults } = read(document);
      if (!parsed || !story)
        return { status: "error", items: [{ kind: DIAGNOSTICS, data: faults }] };
      const graph = mapOf(parsed);
      const items: Item[] = [];
      if (graph.nodes.some(({ kind }) => kind === "knot"))
        items.push({ kind: "application/vnd.playground.graph+json", data: graph });
      else
        items.push(note("The story has no knots. A knot begins with a line such as === cave ==="));
      if (stats)
        items.push(
          note(
            `${count(stats.words, "word")}, ${count(stats.knots - stats.functions, "knot")}, ${count(stats.choices, "choice")}`,
          ),
        );
      return { status: "ok", items };
    },
  },
  action: ({ document, args }) => told(read(document), standing(args)),
});
