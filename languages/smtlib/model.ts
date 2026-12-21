/**
 * Z3's answers as tables: a model, with a row for each constant, and for each function a row for
 * every argument its definition tells apart and one for the rest; and an unsat core, with what
 * each of its names asserts.
 */
import { type List, type Node, type Piece, read } from "./reader.ts";

export interface Table {
  columns: string[];
  rows: string[][];
}

/** Rows shown of one table. */
const MAX_ROWS = 1000;

const isList = (node: Node | undefined): node is List => node?.type === "list";
const head = (node: Node | undefined): string | undefined => {
  const first = isList(node) ? node.items[0] : undefined;
  return first?.type === "symbol" ? first.text : undefined;
};

/**
 * The arguments the condition of a function's `ite` names: `(= x!0 1)`, or an `and` of those.
 * Undefined when it is anything else.
 */
function argumentsOf(
  condition: Node | undefined,
  parameters: string[],
  show: (node: Node) => string,
): string[] | undefined {
  if (!isList(condition)) return undefined;
  const tests = head(condition) === "and" ? condition.items.slice(1) : [condition];
  const values = new Map<string, string>();
  for (const test of tests) {
    if (!isList(test) || head(test) !== "=" || test.items.length !== 3) return undefined;
    const [, name, value] = test.items as [Node, Node, Node];
    if (name.type !== "symbol" || !parameters.includes(name.text)) return undefined;
    values.set(name.text, show(value));
  }
  return parameters.map((p) => values.get(p) ?? "_");
}

/** A name the script declares or defines. */
export interface ScriptName {
  name: string;
  defined: boolean;
}

/**
 * The table of the model in `answer`, in the order of the script's names, or undefined if it
 * gives nothing a value. Z3 repeats the constants the script defines with their terms: the table
 * has their values, from `valuesOf`, the answer of a `get-value` for them.
 */
export function modelTable(
  answer: string,
  script: ScriptName[] = [],
  valuesOf: (terms: string[]) => string = () => "",
): Table | undefined {
  const model = read(answer)[0]?.node;
  if (!model) return undefined;
  const show = (node: Node, text = answer) => text.slice(node.start, node.end).replace(/\s+/g, " ");
  const order = new Map(script.map(({ name }, i) => [name, i]));
  const defined = new Set(script.filter((s) => s.defined).map((s) => s.name));
  const found: { name: string; rows: string[][] }[] = [];
  const toEvaluate: string[][] = [];
  for (const definition of model.items) {
    if (!isList(definition) || !/^define-fun(-rec)?$/.test(head(definition) ?? "")) continue;
    const [, symbol, parameters, sort, body] = definition.items;
    if (symbol?.type !== "symbol" || !isList(parameters) || !sort || !body) continue;
    const name = show(symbol);
    const rows: string[][] = [];
    found.push({ name: symbol.text, rows });
    if (parameters.items.length === 0) {
      const row = [name, show(sort), show(body)];
      rows.push(row);
      if (defined.has(symbol.text)) toEvaluate.push(row);
      continue;
    }
    const names = parameters.items.map((p) => {
      const own = isList(p) ? p.items[0] : undefined;
      return own?.type === "symbol" ? own.text : "";
    });
    let rest = body;
    while (head(rest) === "ite") {
      const [, condition, value, otherwise] = (rest as List).items;
      const values = argumentsOf(condition, names, show);
      if (!values || !value || !otherwise) break;
      rows.push([`(${name} ${values.join(" ")})`, show(sort), show(value)]);
      rest = otherwise;
    }
    const first = rest === body;
    rows.push([
      `(${name} ${names.map((n) => (first ? n : "_")).join(" ")})`,
      show(sort),
      show(rest),
    ]);
  }
  if (toEvaluate.length > 0) {
    const answered = valuesOf(toEvaluate.map(([name = ""]) => name));
    for (const [i, pair] of (read(answered)[0]?.node?.items ?? []).entries()) {
      const value = isList(pair) ? pair.items[1] : undefined;
      if (value) toEvaluate[i]?.splice(2, 1, show(value, answered));
    }
  }
  const place = ({ name }: { name: string }) => order.get(name) ?? order.size;
  const rows = found.sort((a, b) => place(a) - place(b)).flatMap((f) => f.rows);
  return rows.length === 0
    ? undefined
    : { columns: ["Symbol", "Sort", "Value"], rows: rows.slice(0, MAX_ROWS) };
}

/** The last term in `node` that has the name `name`: `(! term :named name)`. */
function termNamed(node: Node | undefined, name: string): Node | undefined {
  if (!isList(node)) return undefined;
  const at = node.items.findIndex(
    (item, i) =>
      item.type === "keyword" &&
      item.text === ":named" &&
      node.items[i + 1]?.type === "symbol" &&
      (node.items[i + 1] as { text: string }).text === name,
  );
  if (at > 0) return node.items[1];
  for (const item of [...node.items].reverse()) {
    const found = termNamed(item, name);
    if (found) return found;
  }
  return undefined;
}

/**
 * The table of the unsat core in `answer`: each name with its term in the script's `pieces`, or, for
 * what a check-sat-assuming assumed, with nothing. Undefined if the core is empty.
 */
export function coreTable(answer: string, text: string, pieces: Piece[]): Table | undefined {
  const core = read(answer)[0]?.node?.items ?? [];
  const rows = core.slice(0, MAX_ROWS).map((item) => {
    const shown = answer.slice(item.start, item.end).replace(/\s+/g, " ");
    if (item.type !== "symbol") return [shown, "assumed"];
    for (const piece of [...pieces].reverse()) {
      const term = termNamed(piece.node, item.text);
      if (term) return [shown, text.slice(term.start, term.end).replace(/\s+/g, " ")];
    }
    return [shown, "assumed"];
  });
  return rows.length === 0 ? undefined : { columns: ["Name", "Assertion"], rows };
}
