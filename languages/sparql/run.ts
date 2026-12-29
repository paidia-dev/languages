/**
 * The outputs of the SPARQL package, all by Oxigraph: what a query answers or an update changes, the graph
 * of the data, and a page's tests. A query can take long, so this worker is not the editor's. Each run loads
 * the data anew: what an update changes is gone after it.
 */
import type { Item } from "@paidia/protocol";
import { type Diagnostic, type ProduceContext, serve, type TextDocument } from "@paidia/worker";
import init, { type Quad, Store, type Term } from "oxigraph/web.js";
import { inFile } from "../beside.ts";
import { Checks, type Verdict } from "../checks.ts";
import { type Cell, code, count, MAX_ROWS, note, rowsOf, table } from "../show.ts";
import { Text } from "../text.ts";
import { dataOf, drawing, load, Names, triples, turtle } from "./data.ts";

declare const __OXIGRAPH_VERSION__: string;

/** A term in SPARQL's JSON for answers. */
interface Json {
  type: "uri" | "bnode" | "literal" | "triple";
  value: string | { subject: Json; predicate: Json; object: Json };
  datatype?: string;
  "xml:lang"?: string;
}
const KINDS = { uri: "NamedNode", bnode: "BlankNode", literal: "Literal", triple: "Quad" } as const;

function term({ type, value, datatype, "xml:lang": language = "" }: Json): Term {
  const parts = Object.entries(typeof value === "object" ? value : {});
  return {
    termType: KINDS[type],
    value: String(value),
    language,
    datatype: { value: datatype ?? "http://www.w3.org/2001/XMLSchema#string" },
    ...Object.fromEntries(parts.map(([name, part]) => [name, term(part)])),
  } as Term;
}

/** The first word of a query or an update, after its comments, version and prefixes. */
const form = (text: string): string =>
  /^(?:\s|#[^\n]*(?:\n|$)|(?:prefix\s+\S*\s*|base\s*)<[^>]*>|version\s*(["']).*?\1)*([a-z]+)/i
    .exec(text)?.[2]
    ?.toLowerCase() ?? "";
const QUERIES = ["select", "ask", "construct", "describe", ""];

type Outcome =
  | { kind: "answers"; columns: string[]; rows: (Term | undefined)[][] }
  | { kind: "truth"; truth: boolean }
  | { kind: "graph"; quads: Quad[] }
  | { kind: "change"; added: Quad[]; removed: Quad[]; after: Quad[] };

/** Oxigraph reads as many letters as a keyword has before it compares them: behind the text there must be as many. */
const ROOM = `\n${" ".repeat(20)}`;

/** Runs a query, or an update, which changes the store. */
function run(store: Store, written: string): Outcome {
  const text = written + ROOM;
  if (!QUERIES.includes(form(text))) {
    const before = store.match();
    store.update(text);
    const after = store.match();
    const without = (quads: Quad[], others: Quad[]) => {
      const known = new Set(others.map(String));
      return quads.filter((quad) => !known.has(String(quad)));
    };
    return {
      kind: "change",
      added: without(after, before),
      removed: without(before, after),
      after,
    };
  }
  // CONSTRUCT and DESCRIBE have no answer in that format.
  if (["construct", "describe"].includes(form(text)))
    return { kind: "graph", quads: store.query(text) as Quad[] };
  const answer = JSON.parse(store.query(text, { results_format: "json" })) as {
    head: { vars?: string[] };
    boolean?: boolean;
    results?: { bindings: Record<string, Json>[] };
  };
  if (answer.boolean !== undefined) return { kind: "truth", truth: answer.boolean };
  const columns = answer.head.vars ?? [];
  // Oxigraph has those of a star by the alphabet: they come as the query names them.
  const place = (name: string) => text.search(new RegExp(`[?$]${name}(?!\\w)`));
  if (/\bselect\s+((distinct|reduced)\s+)?\*/i.test(text))
    columns.sort((a, b) => place(a) - place(b));
  const rows = (answer.results?.bindings ?? []).map((row) =>
    columns.map((name) => row[name] && term(row[name])),
  );
  return { kind: "answers", columns, rows };
}

function shown(outcome: Outcome, names: Names): Item[] {
  if (outcome.kind === "truth") return [note(outcome.truth ? "Yes." : "No.")];
  if (outcome.kind === "graph") {
    const { quads } = outcome;
    if (quads.length === 0) return [note("There is no triple: nothing in the data fits.")];
    return [...drawing(quads, names), code("sparql", turtle(quads, names))];
  }
  if (outcome.kind === "answers") {
    const { columns, rows } = outcome;
    if (rows.length === 0) return [note("There is no answer: nothing in the data fits.")];
    const first = rows.slice(0, MAX_ROWS);
    return [
      table(
        columns,
        first.map((row) => row.map((value) => (value ? names.cell(value) : null))),
      ),
      ...rowsOf(first.length, rows.length, false).map((said) => note(said)),
    ];
  }
  const changed = (what: string, quads: Quad[]): Cell[][] =>
    quads.map(({ subject, predicate, object, graph }) => [
      what,
      ...[subject, predicate, object].map((part) => names.written(part)),
      graph.termType === "DefaultGraph" ? null : names.written(graph),
    ]);
  const rows = [...changed("removed", outcome.removed), ...changed("added", outcome.added)];
  if (rows.length === 0) return [note("The update changes nothing.")];
  const columns = ["Change", "Subject", "Predicate", "Object"];
  if (rows.some((row) => row[4] !== null)) columns.push("Graph");
  return [
    table(
      columns,
      rows.slice(0, MAX_ROWS).map((row) => row.slice(0, columns.length)),
    ),
    ...rowsOf(Math.min(rows.length, MAX_ROWS), rows.length, false).map((said) => note(said)),
    note(`The graph has ${count(outcome.after.length, "triple")} now.`),
  ];
}

/** A word or a sign of a query. */
const WORD = "(?:[^\\s(){}[\\],;]+|\\S)";

/** An error of Oxigraph's at its place: the word where the text cannot go on, or its last one. */
function problem({ text, codeStart }: TextDocument, error: unknown): Diagnostic {
  const said = (error as Error).message;
  const document = new Text(text + ROOM);
  const [, line, column, expected = ""] = /^error at (\d+):(\d+): expected (.*)/s.exec(said) ?? [];
  if (!line) {
    const start = document.position(codeStart);
    const message = said.startsWith("HTTP client")
      ? "LOAD needs a network, and here is none."
      : said;
    return { range: { start, end: start }, severity: 1, source: "oxigraph", message };
  }
  // Of what it expects only whole sentences help, such as `Prefix not found`.
  const sentence = /(?:^|, |one of )([A-Z][a-z]+ [^,[\]]+)/.exec(expected)?.[1];
  // A keyword fails at the end of its letters, so the shortest one began where the text goes wrong.
  const keywords = expected.replace(/^one of /, "").split(", ");
  const read = Math.min(...keywords.map((word) => (/^\w+$/.test(word) ? word.length : 0)));
  const at = document.offset({ line: Number(line) - 1, character: Number(column) - 1 }) - read;
  const inside = sentence !== undefined || text.slice(at).trim() === "";
  const before = new RegExp(`${WORD}\\s*$`).exec(text.slice(0, at));
  const start = inside && before ? before.index : Math.min(at, text.length);
  const end = start + (new RegExp(`^${WORD}`).exec(text.slice(start))?.[0].length ?? 0);
  const [prefix] = /[^\s:]*:/.exec(text.slice(start, end)) ?? [];
  const message =
    sentence === "Prefix not found"
      ? `The prefix ${prefix} is not declared.`
      : (sentence ?? "The query cannot be read past this place.");
  return { range: document.range(start, end), severity: 1, source: "oxigraph", message };
}

/** For a query with too many answers for the module's memory, such as one of patterns that nothing joins. */
const FULL =
  "The query has more answers than there is memory for. Join its patterns by a variable that they share, or add a LIMIT.";

/** What `make` gives for data that can be read, or the errors: in a file, or the query's. */
function sound({ document }: ProduceContext, make: () => Item[]) {
  const wrong = [...dataOf(document.files).mistakes].map(([name, mistake]) =>
    inFile(document, name, /(?!)/, [mistake], "oxigraph"),
  );
  try {
    if (wrong.length === 0) return { status: "ok" as const, items: make() };
  } catch (error) {
    const spent = error instanceof WebAssembly.RuntimeError;
    wrong.push(problem(document, spent ? new Error(FULL) : error));
    // The module is of no use after it. Once this is said the worker fails, and the host starts another.
    if (spent)
      setTimeout(() => {
        throw error;
      });
  }
  const kind = "application/vnd.playground.diagnostics+json";
  return { status: "error" as const, items: [{ kind, data: wrong }] };
}

/** An outcome as lines that can be compared: one for each answer, or for each triple. */
function lines(outcome: Outcome, names: Names): string[] {
  const written = (part: Term | undefined) =>
    part?.termType === "BlankNode" ? "_:" : part ? names.written(part) : "nothing";
  const triple = ({ subject, predicate, object, graph }: Quad) =>
    [subject, predicate, object, ...(graph.termType === "DefaultGraph" ? [] : [graph])]
      .map(written)
      .join(" ");
  if (outcome.kind === "truth") return [outcome.truth ? "yes" : "no"];
  if (outcome.kind === "answers") return outcome.rows.map((row) => row.map(written).join(", "));
  return (outcome.kind === "graph" ? outcome.quads : outcome.after).map(triple);
}

/** Whether two outcomes are the same: the answers in any order, unless the solution orders them. */
function judged(want: string[], got: string[], ordered: boolean): Omit<Verdict, "name"> {
  const without = (all: string[], others: string[]) => {
    const left = [...others];
    return all.filter((line) => {
      const at = left.indexOf(line);
      if (at >= 0) left.splice(at, 1);
      return at < 0;
    });
  };
  const missing = without(want, got);
  const extra = without(got, want);
  const said = [
    ...(missing.length > 0 ? [`missing: ${missing[0]}`] : []),
    ...(extra.length > 0 ? [`too many: ${extra[0]}`] : []),
  ];
  if (said.length === 0 && ordered && want.some((line, at) => line !== got[at]))
    said.push("the answers are right, but in another order");
  if (said.length === 0) return { ok: true };
  const answers = [count(want.length, "answer"), count(got.length, "answer")] as const;
  const counts = want.length === got.length ? {} : { expected: answers[0], got: answers[1] };
  return { ok: false, message: said.join("\n"), ...counts };
}

/**
 * A page's tests: the solution, whose outcome the reader's must equal, and after it updates that change the
 * data, each to compare once more. A line `## name` begins each one.
 */
function check(ctx: ProduceContext): Item[] {
  const { tests, document } = ctx;
  if (tests === undefined) return [];
  const { files, text } = document;
  const parts = /^## /m.test(tests) ? tests.split(/^## /m).slice(1) : [`The answers\n${tests}`];
  const checks = new Checks(ctx);
  const data = dataOf(files);
  const names = new Names(data);
  const solution = parts[0]?.replace(/.*/, "") ?? "";
  const ordered = /\border\s+by\b/i.test(solution);
  // The reader's own mistakes are no verdict.
  run(load(data), text);
  for (const [at, part] of parts.entries()) {
    const name = part.split("\n", 1)[0]?.trim() ?? "";
    checks.begin(name);
    try {
      const outcome = (query: string) => {
        const store = load(data);
        for (const update of parts.slice(1, at + 1)) store.update(update.replace(/.*/, ""));
        return lines(run(store, query), names);
      };
      checks.add({ name, ...judged(outcome(solution), outcome(text), ordered) });
    } catch (error) {
      checks.add({ name, ok: false, message: problem(document, error).message });
    }
  }
  checks.close("tests.rq");
  return [];
}

serve(
  init({ module_or_path: fetch("oxigraph.wasm") }).then(() => ({
    name: "oxigraph",
    version: __OXIGRAPH_VERSION__,
    produce: {
      run: (ctx) =>
        sound(ctx, () => {
          const { files, text } = ctx.document;
          const data = dataOf(files);
          return shown(run(load(data), text), new Names(data, text));
        }),
      data: (ctx) => {
        const { files, text } = ctx.document;
        const data = dataOf(files);
        const texts = data.files.map((file) => code("sparql", file.text));
        const drawn = () => [...drawing(triples(data), new Names(data)), ...texts];
        // Over no data a query ends at once: what is wrong with it stands under the data.
        const { status, items } = sound(ctx, () => {
          run(new Store(), text);
          return [];
        });
        return { status, items: [...(data.mistakes.size > 0 ? [] : drawn()), ...items] };
      },
      check: (ctx) => sound(ctx, () => check(ctx)),
    },
  })),
);
