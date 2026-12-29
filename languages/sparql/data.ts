/**
 * The data that a query is about, in Oxigraph, and RDF as a reader sees it: names shortened by the
 * prefixes, a graph as a drawing and as Turtle. The data are the page's files beside the query, or without
 * any the small graph of logicians.ttl.
 */
import type { Item } from "@paidia/protocol";
import type { TextDocument } from "@paidia/worker";
import { parse, type Quad, Store, type Term } from "oxigraph/web.js";
import { escaped, type Mistake } from "../beside.ts";
import { type Cell, cell, count, note } from "../show.ts";
import logicians from "./logicians.ttl?raw";

/** The formats of RDF that Oxigraph reads, by the end of a file's name. */
const FORMATS = ["ttl", "nt", "nq", "trig", "rdf", "jsonld"];
const formatOf = (name: string) =>
  FORMATS.find((format) => name.toLowerCase().endsWith(`.${format}`)) ?? "";

export interface Data {
  files: TextDocument["files"];
  /** What is wrong with a file, by its name. */
  mistakes: Map<string, Mistake>;
}

const OWN: Data = { files: [{ name: "logicians.ttl", text: logicians }], mistakes: new Map() };

let last: { key: string; data: Data } | undefined;
/** The files with data, or the built-in one. The same files give the same object, read once. */
export function dataOf(files: TextDocument["files"]): Data {
  const given = files.filter(({ name }) => formatOf(name));
  if (given.length === 0) return OWN;
  const key = JSON.stringify(given);
  if (last?.key === key) return last.data;
  const mistakes = new Map<string, Mistake>();
  for (const { name, text } of given)
    try {
      parse(text, { format: formatOf(name) });
    } catch (error) {
      const said = (error as Error).message;
      const [, line, message] = /^Parser error at line (\d+).*?: (.*)/s.exec(said) ?? [];
      mistakes.set(
        name,
        line ? { line: Number(line), message: String(message) } : { message: said },
      );
    }
  last = { key, data: { files: given, mistakes } };
  return last.data;
}

export function load({ files }: Data): Store {
  const store = new Store();
  for (const { name, text } of files) store.load(text, { format: formatOf(name) });
  return store;
}

/** The triples of the data in the order of the files. */
export const triples = ({ files }: Data): Quad[] =>
  files.flatMap(({ name, text }) => parse(text, { format: formatOf(name) }));

const XSD = "http://www.w3.org/2001/XMLSchema#";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";

/** The names of a page: IRIs by their prefixes, and blank nodes counted as they appear. */
export class Names {
  /** By the prefix. The query's own come last and win. */
  readonly prefixes = new Map([
    ["rdf", RDF],
    ["rdfs", "http://www.w3.org/2000/01/rdf-schema#"],
    ["xsd", XSD],
  ]);
  readonly #blank = new Map<string, string>();

  constructor({ files }: Data, query = "") {
    for (const text of [...files.map((file) => file.text), query])
      for (const [, prefix = "", iri = ""] of text.matchAll(
        /\bprefix\s+([^\s:#<]*):\s*<([^<>\s]*)>/gi,
      ))
        this.prefixes.set(prefix, iri);
  }

  /** An IRI as a query writes it: `foaf:name`, or `<http://…>`. */
  #iri(iri: string): string {
    const names = [...this.prefixes].flatMap(([prefix, start]) =>
      start && iri.startsWith(start) && /^(\w([\w.-]*[\w-])?)?$/.test(iri.slice(start.length))
        ? [`${prefix}:${iri.slice(start.length)}`]
        : [],
    );
    return names.sort((a, b) => a.length - b.length)[0] ?? `<${iri}>`;
  }

  /** A term as a query writes it. */
  written(term: Term): string {
    const { termType, value } = term;
    if (termType === "NamedNode") return this.#iri(value);
    if (termType === "Quad")
      return `<<( ${[term.subject, term.predicate, term.object].map((t) => this.written(t)).join(" ")} )>>`;
    if (termType === "BlankNode") {
      const name = this.#blank.get(value) ?? `_:b${this.#blank.size + 1}`;
      this.#blank.set(value, name);
      return name;
    }
    const type = term.datatype.value;
    if (term.language) return `${JSON.stringify(value)}@${term.language}`;
    if (type === `${XSD}string`) return JSON.stringify(value);
    if ([`${XSD}integer`, `${XSD}decimal`, `${XSD}boolean`].includes(type)) return value;
    return `${JSON.stringify(value)}^^${this.#iri(type)}`;
  }

  /** A term in a table: a text, a date and a number as they are, all else as a query writes it. */
  cell(term: Term): Cell {
    const type = term.termType === "Literal" && !term.language ? term.datatype.value : "";
    if (type === `${XSD}boolean`) return term.value === "true" || term.value === "1";
    if (!type.startsWith(XSD)) return this.written(term);
    return type === `${XSD}string` ? term.value : cell(term.value);
  }
}

/** The parts of a triple as a reader sees them: `ex:ada`, `a`, `foaf:Person`. */
function parts({ subject, predicate, object }: Quad, names: Names) {
  const type = predicate.value === `${RDF}type`;
  return {
    subject: names.written(subject),
    predicate: type ? "a" : names.written(predicate),
    object: names.written(object),
    /** Whether the object is drawn as a node: a type and a text stand in their subject's. */
    node: !type && object.termType !== "Literal",
  };
}

/** Triples as Turtle, by their subjects and predicates. */
export function turtle(quads: readonly Quad[], names: Names): string {
  const subjects = new Map<string, Map<string, string[]>>();
  for (const quad of quads) {
    const { subject, predicate, object } = parts(quad, names);
    const said = subjects.get(subject) ?? new Map<string, string[]>();
    subjects.set(subject, said);
    const objects = said.get(predicate) ?? [];
    said.set(predicate, objects);
    objects.push(object);
  }
  const text = [...subjects]
    .map(([subject, said]) => {
      const typed = [...said].sort(([a], [b]) => Number(b === "a") - Number(a === "a"));
      const all = typed.map(([predicate, objects]) => `${predicate} ${objects.join(", ")}`);
      return `${subject} ${all.join(" ;\n  ")} .\n`;
    })
    .join("\n");
  const bare = text.replace(/"(?:[^"\\]|\\.)*"/g, '""');
  const used = [...names.prefixes].filter(([p]) =>
    new RegExp(`(^|[\\s^(])${escaped(p)}:`, "m").test(bare),
  );
  const declared = used.map(([prefix, iri]) => `@prefix ${prefix}: <${iri}> .\n`);
  return [...declared, ...(declared.length > 0 ? ["\n"] : []), text].join("");
}

/** As many nodes can be read in a drawing, and as many lines in a node. */
const MOST = 60;
const MOST_LINES = 20;

export function drawing(quads: readonly Quad[], names: Names): Item[] {
  const labels = new Map<string, string[]>();
  const add = (id: string, ...lines: string[]) => {
    const label = labels.get(id) ?? [id];
    labels.set(id, label);
    label.push(...lines);
  };
  const edges = quads.flatMap((quad) => {
    const { subject: from, predicate: label, object: to, node } = parts(quad, names);
    add(from, ...(node ? [] : [`${label} ${to}`]));
    if (!node) return [];
    add(to);
    return [{ from, to, label }];
  });
  const nodes = [...labels].slice(0, MOST).map(([id, lines]) => {
    const more = lines.length - MOST_LINES;
    const shown = more > 0 ? [...lines.slice(0, MOST_LINES), `and ${more} more`] : lines;
    return { id, label: shown.join("\n") };
  });
  const shown = new Set(nodes.map(({ id }) => id));
  const both = edges.filter(({ from, to }) => shown.has(from) && shown.has(to));
  const more = `The drawing has ${MOST} of ${count(labels.size, "node")}.`;
  return [
    {
      kind: "application/vnd.playground.graph+json",
      data: { nodes, edges: both, layout: "layered" },
    },
    ...(labels.size > MOST ? [note(more)] : []),
  ];
}
